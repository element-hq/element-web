/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    BaseViewModel,
    type IntegrationManagerInviteViewSnapshot,
    type IntegrationManagerInviteViewModel as IntegrationManagerInviteViewModelInterface,
} from "@element-hq/web-shared-components";
import { RoomStateEvent, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { mediaFromMxc } from "../../customisations/Media";
import { inviteSharesHistory } from "../../utils/room/inviteSharesHistory";

// The size the invitee's avatar is shown at, in CSS pixels
const AVATAR_SIZE = 44;

interface IntegrationManagerInviteViewModelProps {
    /**
     * The client to invite with.
     */
    client: MatrixClient;
    /**
     * The room the integration manager wants to invite the user to.
     */
    room: Room;
    /**
     * The Matrix ID of the user the integration manager wants to invite.
     */
    userId: string;
    /**
     * Called with whether the user confirmed the invite and, if they did, whether they were warned at the time that
     * the room's history would be shared.
     */
    onFinished: (confirmed: boolean, warnedSharesHistory?: boolean) => void;
}

/**
 * ViewModel for the prompt confirming an invite which an integration manager wants to send on the user's behalf.
 */
export class IntegrationManagerInviteViewModel
    extends BaseViewModel<IntegrationManagerInviteViewSnapshot, IntegrationManagerInviteViewModelProps>
    implements IntegrationManagerInviteViewModelInterface
{
    public constructor(props: IntegrationManagerInviteViewModelProps) {
        super(props, {
            userId: props.userId,
            roomName: props.room.name,
            sharesHistory: inviteSharesHistory(props.room),
            // A first guess from the room's state, until the crypto store says whether the room is encrypted
            encrypted: props.room.hasEncryptionStateEvent(),
            loading: true,
        });
        // The homeserver can change the room's state while the prompt is open, so keep the warning up to date
        this.disposables.trackListener(props.room, RoomStateEvent.Update, this.onRoomStateUpdate);
        void this.load();
    }

    private onRoomStateUpdate = (): void => {
        this.snapshot.merge({
            sharesHistory: inviteSharesHistory(this.props.room),
            // A room cannot stop being encrypted, so only the change to encrypted is followed
            ...(this.props.room.hasEncryptionStateEvent() && { encrypted: true }),
        });
    };

    /**
     * Looks up the invitee's profile, and whether the room is encrypted.
     */
    private async load(): Promise<void> {
        const { client, userId } = this.props;
        const [encrypted, profile] = await Promise.all([
            this.isRoomEncrypted(),
            client.getProfileInfo(userId).catch((e) => {
                logger.warn(`Unable to get the profile of ${userId}`, e);
                return undefined;
            }),
        ]);
        if (this.isDisposed) return;

        const avatarUrl = profile?.avatar_url
            ? (mediaFromMxc(profile.avatar_url, client).getSquareThumbnailHttp(AVATAR_SIZE) ?? undefined)
            : undefined;
        this.snapshot.merge({
            displayName: profile?.displayname || undefined,
            avatarUrl,
            // The room may have become encrypted while loading
            encrypted: encrypted || this.snapshot.current.encrypted,
            loading: false,
        });
    }

    /**
     * Whether the room is encrypted. The crypto store remembers this even if the homeserver later hides the room's
     * encryption state, so it is asked as well as the room's state.
     */
    private async isRoomEncrypted(): Promise<boolean> {
        if (this.props.room.hasEncryptionStateEvent()) return true;
        try {
            return !!(await this.props.client.getCrypto()?.isEncryptionEnabledInRoom(this.props.room.roomId));
        } catch (e) {
            logger.warn("Unable to check whether the room is encrypted", e);
            return true; // warn about encrypted history, in case it is
        }
    }

    public invite = (): void => {
        // Report the warning as shown when the user clicked, so the caller can check it still holds before inviting
        this.props.onFinished(true, this.snapshot.current.sharesHistory);
    };

    public cancel = (): void => {
        this.props.onFinished(false);
    };
}
