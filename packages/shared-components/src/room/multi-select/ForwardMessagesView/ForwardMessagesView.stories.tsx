/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import preview from "../../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";

import {
    ForwardMessagesView,
    type ForwardMessagesViewActions,
    type ForwardMessagesViewSnapshot,
} from "./ForwardMessagesView";
import { type RoomOfRoomPickerView } from "../../../core/RoomPickerView";
import { useMockedViewModel } from "../../../core/viewmodel";
import { withViewDocs } from "../../../../.storybook/withViewDocs";

type ForwardMessagesViewProps = ForwardMessagesViewSnapshot & ForwardMessagesViewActions;

const ForwardMessagesViewWrapperImpl = ({
    toggleRoom,
    search,
    unSelectLastRoom,
    renderRoomAvatar,
    forward,
    cancel,
    ...snapshot
}: ForwardMessagesViewProps): JSX.Element => {
    const vm = useMockedViewModel(snapshot, {
        toggleRoom,
        search,
        unSelectLastRoom,
        renderRoomAvatar,
        forward,
        cancel,
    });
    // The dialog around the view sets its width in the app.
    return (
        <div style={{ width: "496px" }}>
            <ForwardMessagesView vm={vm} />
        </div>
    );
};
const ForwardMessagesViewWrapper = withViewDocs(ForwardMessagesViewWrapperImpl, ForwardMessagesView);

const now = new Date("2025-08-01T12:00:00Z").getTime();

/** A chat for the stories. People have a timestamp, rooms don't, as in the app. */
function makeRoom(id: string, name: string, isPerson = false): RoomOfRoomPickerView {
    return {
        id: `!${id}:matrix.org`,
        name,
        description: isPerson ? `@${id}:matrix.org` : `#${id}:matrix.org`,
        timestamp: isPerson ? now - 60 * 1000 : undefined,
        selected: false,
    };
}

const rooms = [
    makeRoom("marketing", "Marketing"),
    makeRoom("riley", "Riley O'Moore", true),
    makeRoom("design", "Design"),
    makeRoom("management", "Management"),
    makeRoom("drew", "Drew Cannon", true),
    makeRoom("rebranding", "Rebranding project"),
    makeRoom("sales", "Sales"),
];

/** The same chats, with the ones in `ids` picked. */
function pick(list: RoomOfRoomPickerView[], ids: string[]): RoomOfRoomPickerView[] {
    return list.map((room) => ({ ...room, selected: ids.includes(room.id) }));
}

const colours = ["#c3e7d1", "#f5c6cb", "#c6d8f5", "#f5e6c6", "#e0c6f5"];

const meta = preview.meta({
    title: "Room/Multi-select/ForwardMessagesView",
    component: ForwardMessagesViewWrapper,
    tags: ["autodocs"],
    args: {
        rooms,
        suggestions: rooms.slice(0, 5),
        selectedRooms: [],
        placeholder: "Search for people or rooms",
        listTitle: "Chats",
        emptyListText: "No chats found",
        maxRooms: 5,
        toggleRoom: fn(),
        search: fn(),
        unSelectLastRoom: fn(),
        renderRoomAvatar: (room: RoomOfRoomPickerView, size: string): JSX.Element => (
            <div
                style={{
                    width: size,
                    height: size,
                    borderRadius: "50%",
                    backgroundColor: colours[room.name.length % colours.length],
                }}
            />
        ),
        forward: fn(),
        cancel: fn(),
    },
    beforeEach: () => {
        Date.now = () => now;
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/yOgsviyHVkMjA3lEZZlTwh/Multi-select-and-Forward?node-id=391-22000",
        },
    },
});

/** Nothing picked yet: the suggestions come first, then every chat. Forward is disabled. */
export const Default = meta.story();

const picked = ["!design:matrix.org", "!riley:matrix.org"];

/** Picked chats show as pills in the search field, and as checked in the lists. */
export const WithSelection = meta.story({
    args: {
        rooms: pick(rooms, picked),
        suggestions: pick(rooms.slice(0, 5), picked),
        selectedRooms: pick(rooms, picked).filter((room) => room.selected),
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/yOgsviyHVkMjA3lEZZlTwh/Multi-select-and-Forward?node-id=404-37605",
        },
    },
});

/** While searching, the suggestions are hidden and only the matching chats are listed. */
export const Searching = meta.story({
    args: {
        rooms: pick(rooms, picked).filter((room) => room.name.includes("D")),
        suggestions: undefined,
        selectedRooms: pick(rooms, picked).filter((room) => room.selected),
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/yOgsviyHVkMjA3lEZZlTwh/Multi-select-and-Forward?node-id=422-38412",
        },
    },
});

/** No chat matches the search. */
export const NoResults = meta.story({
    args: {
        rooms: [],
        suggestions: undefined,
    },
});

const fivePicked = rooms.slice(0, 5).map((room) => room.id);

/** The most chats are picked: the view says so above the buttons. */
export const LimitReached = meta.story({
    args: {
        rooms: pick(rooms, fivePicked),
        suggestions: pick(rooms.slice(0, 5), fivePicked),
        selectedRooms: pick(rooms, fivePicked).filter((room) => room.selected),
    },
});
