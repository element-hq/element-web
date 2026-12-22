/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type ReactNode } from "react";
import { type MatrixClient, type MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";
import {
    BaseViewModel,
    type ForwardMessagesViewActions,
    type ForwardMessagesViewSnapshot,
    type RoomOfRoomPickerView,
} from "@element-hq/web-shared-components";

import { _t } from "../../../languageHandler";
import RoomAvatar from "../../../components/views/avatars/RoomAvatar";
import QueryMatcher from "../../../autocomplete/QueryMatcher";
import DMRoomMap from "../../../utils/DMRoomMap";
import { filterBoolean } from "../../../utils/arrays";
import { sortRoomsByRecency } from "../../../utils/room/sortRoomsByRecency";
import { forwardEvents } from "../../../events/forward/forwardEvents";

/** The most chats the messages can be forwarded to at once. */
export const MAX_FORWARD_ROOMS = 5;

/** How many suggested chats are listed above the other chats. */
const MAX_SUGGESTIONS = 5;

/** Props for {@link ForwardMessagesDialogViewModel}. */
export interface ForwardMessagesDialogViewModelProps {
    /** The client to send with and to find the chats from. */
    matrixClient: MatrixClient;
    /** The events to forward, ready to send, in the order they should show. */
    events: MatrixEvent[];
    /** The chat the events come from. It isn't offered as a destination. */
    sourceRoomId?: string;
    /** The chats the user visited last, most recent first. They are suggested above the other chats. */
    recentRooms: Room[];
    /**
     * Called when the dialog should close.
     * @param roomIds - The chats the events are being forwarded to, or undefined if the user cancelled.
     */
    onFinished: (roomIds?: string[]) => void;
}

/**
 * View model for the dialog that forwards messages to other chats. The user picks up to {@link MAX_FORWARD_ROOMS}
 * chats they can send to; Forward starts sending and closes the dialog straight away, without waiting for the
 * messages to be sent.
 */
export class ForwardMessagesDialogViewModel
    extends BaseViewModel<ForwardMessagesViewSnapshot, ForwardMessagesDialogViewModelProps>
    implements ForwardMessagesViewActions
{
    /** The chats the user can forward to, most recent activity first. */
    private readonly rooms: Room[];
    /** The chats to suggest, from {@link rooms}. */
    private readonly suggestedRooms: Room[];
    /** The ids of the picked chats, in the order they were picked. */
    private readonly selectedRoomIds = new Set<string>();
    /** What the user typed in the search field. */
    private query = "";

    public constructor(props: ForwardMessagesDialogViewModelProps) {
        const rooms = getForwardableRooms(props.matrixClient, props.sourceRoomId);
        const roomIds = new Set(rooms.map((room) => room.roomId));
        const suggestedRooms = props.recentRooms.filter((room) => roomIds.has(room.roomId)).slice(0, MAX_SUGGESTIONS);

        super(props, {
            rooms: [],
            selectedRooms: [],
            placeholder: _t("forward|multi_select|search_placeholder"),
            listTitle: _t("forward|multi_select|chats"),
            emptyListText: _t("forward|multi_select|no_results"),
            maxRooms: MAX_FORWARD_ROOMS,
        });
        this.rooms = rooms;
        this.suggestedRooms = suggestedRooms;
        this.updateLists();
    }

    /**
     * Pick the chat if it isn't picked, otherwise remove it. Does nothing when picking another chat would go over
     * {@link MAX_FORWARD_ROOMS}.
     * @param roomId - The id of the chat.
     */
    public toggleRoom = (roomId: string): void => {
        if (this.selectedRoomIds.has(roomId)) {
            this.selectedRoomIds.delete(roomId);
        } else if (this.selectedRoomIds.size < MAX_FORWARD_ROOMS) {
            this.selectedRoomIds.add(roomId);
        } else {
            return;
        }
        this.updateLists();
    };

    /** Remove the chat picked last. Does nothing if none is picked. */
    public unSelectLastRoom = (): void => {
        const lastRoomId = Array.from(this.selectedRoomIds).pop();
        if (!lastRoomId) return;
        this.selectedRoomIds.delete(lastRoomId);
        this.updateLists();
    };

    /**
     * List only the chats that match what the user typed. The suggestions are hidden while searching.
     * @param query - What the user typed.
     */
    public search = (query: string): void => {
        this.query = query.trim();
        this.updateLists();
    };

    /** Start forwarding the messages to the picked chats and close the dialog. */
    public forward = (): void => {
        const roomIds = Array.from(this.selectedRoomIds);
        if (roomIds.length === 0) return;
        void forwardEvents(this.props.matrixClient, this.props.events, roomIds);
        this.props.onFinished(roomIds);
    };

    /** Close the dialog without forwarding. */
    public cancel = (): void => {
        this.props.onFinished();
    };

    /**
     * Render the avatar of a chat in the lists or in a pill.
     * @param room - The chat.
     * @param size - The size of the avatar, such as "32px".
     */
    public renderRoomAvatar = (room: RoomOfRoomPickerView, size: string): ReactNode => {
        const sdkRoom = this.props.matrixClient.getRoom(room.id);
        if (!sdkRoom) {
            logger.warn(`Cannot render the avatar of unknown room ${room.id}`);
            return null;
        }
        return <RoomAvatar room={sdkRoom} size={size} />;
    };

    /** Rebuild the lists and the pills from the search and the picked chats. */
    private updateLists(): void {
        const selectedRooms = filterBoolean(
            Array.from(this.selectedRoomIds, (roomId) => this.props.matrixClient.getRoom(roomId)),
        ).map((room) => this.toViewRoom(room));

        if (this.query) {
            const matches = new QueryMatcher<Room>(this.rooms, {
                keys: ["name"],
                funcs: [(room) => filterBoolean([room.getCanonicalAlias(), ...room.getAltAliases()])],
                shouldMatchWordsOnly: false,
            }).match(this.query);
            this.snapshot.merge({
                rooms: matches.map((room) => this.toViewRoom(room)),
                suggestions: undefined,
                selectedRooms,
            });
            return;
        }

        this.snapshot.merge({
            rooms: this.rooms.map((room) => this.toViewRoom(room)),
            suggestions: this.suggestedRooms.map((room) => this.toViewRoom(room)),
            selectedRooms,
        });
    }

    /** What the view shows for a chat. */
    private toViewRoom(room: Room): RoomOfRoomPickerView {
        const dmUserId = DMRoomMap.shared().getUserIdForRoomId(room.roomId);
        const lastActive = room.getLastActiveTimestamp();
        return {
            id: room.roomId,
            name: room.name,
            // People are shown with their user ID, rooms with their address when they have one.
            description: dmUserId ?? room.getCanonicalAlias() ?? room.roomId,
            // As in Figma, only conversations with people show when they were last active.
            timestamp: dmUserId && lastActive > 0 ? lastActive : undefined,
            selected: this.selectedRoomIds.has(room.roomId),
        };
    }
}

/**
 * The chats the user can forward to, most recent activity first: joined chats they may send messages in, apart from
 * spaces and the chat the messages come from.
 */
function getForwardableRooms(cli: MatrixClient, sourceRoomId?: string): Room[] {
    const rooms = cli
        .getVisibleRooms()
        .filter(
            (room) =>
                room.roomId !== sourceRoomId &&
                room.getMyMembership() === KnownMembership.Join &&
                !room.isSpaceRoom() &&
                room.maySendMessage(),
        );
    return sortRoomsByRecency(rooms, cli.getSafeUserId());
}
