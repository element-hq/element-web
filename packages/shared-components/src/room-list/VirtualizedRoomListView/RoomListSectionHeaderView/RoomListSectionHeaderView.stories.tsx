/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";
import { DragDropProvider } from "@dnd-kit/react";
import { PointerActivationConstraints, PointerSensor } from "@dnd-kit/dom";

import {
    RoomListSectionHeaderView,
    type RoomListSectionHeaderViewSnapshot,
    type RoomListSectionHeaderActions,
    type RoomListSectionHeaderViewProps,
} from "./RoomListSectionHeaderView";
import { useMockedViewModel } from "../../../core/viewmodel";
import { withViewDocs } from "../../../../.storybook/withViewDocs";

type RoomListSectionHeaderProps = RoomListSectionHeaderViewSnapshot &
    RoomListSectionHeaderActions &
    Omit<RoomListSectionHeaderViewProps, "vm">;

const RoomListSectionHeaderViewWrapperImpl = ({
    onClick,
    onFocus,
    editSection,
    removeSection,
    isFocused,
    sectionIndex,
    sectionCount,
    indexInList,
    roomCountInSection,
    ...rest
}: RoomListSectionHeaderProps): JSX.Element => {
    const vm = useMockedViewModel(rest, {
        onClick,
        editSection,
        removeSection,
    });
    return (
        <RoomListSectionHeaderView
            vm={vm}
            onFocus={onFocus}
            isFocused={isFocused}
            sectionIndex={sectionIndex}
            sectionCount={sectionCount}
            indexInList={indexInList}
            roomCountInSection={roomCountInSection}
        />
    );
};
const RoomListSectionHeaderViewWrapper = withViewDocs(RoomListSectionHeaderViewWrapperImpl, RoomListSectionHeaderView);

const meta = preview.meta({
    title: "Room List/RoomListSectionHeaderView",
    component: RoomListSectionHeaderViewWrapper,
    tags: ["autodocs"],
    args: {
        id: "favourites",
        title: "Favourites",
        isExpanded: true,
        isFocused: false,
        isUnread: false,
        notification: {
            hasAnyNotificationOrActivity: false,
            isUnsentMessage: false,
            invited: false,
            isMention: false,
            isActivityNotification: false,
            isNotification: false,
            hasUnreadCount: false,
            count: 0,
            muted: false,
        },
        displaySectionMenu: true,
        canBeReordered: true,
        acceptedRoomKind: "any",
        onClick: fn(),
        onFocus: fn(),
        editSection: fn(),
        removeSection: fn(),
        sectionIndex: 1,
        sectionCount: 3,
        roomCountInSection: 5,
        indexInList: 3,
    },
    decorators: [
        (Story) => (
            <DragDropProvider
                sensors={[
                    PointerSensor.configure({
                        activationConstraints: [
                            new PointerActivationConstraints.Distance({
                                value: 5,
                            }),
                        ],
                    }),
                ]}
            >
                <div role="treegrid" style={{ width: "320px" }}>
                    <Story />
                </div>
            </DragDropProvider>
        ),
    ],
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/rTaQE2nIUSLav4Tg3nozq7/Compound-Web-Components?node-id=10657-20703&p=f",
        },
    },
});
export const Default = meta.story();

export const Collapsed = meta.story({
    args: {
        isExpanded: false,
    },
});

export const LongTitle = meta.story({
    args: {
        title: "This is a very long title that should be truncated with an ellipsis",
    },
});

export const FirstHeader = meta.story({
    args: {
        sectionIndex: 0,
    },
});

export const LastHeaderCollapsed = meta.story({
    args: {
        isExpanded: false,
        sectionIndex: 2,
    },
});

export const Unread = meta.story({
    args: {
        isUnread: true,
    },
});

export const WithNotificationDecoration = meta.story({
    args: {
        isUnread: true,
        notification: {
            hasAnyNotificationOrActivity: true,
            isUnsentMessage: true,
            invited: true,
            isMention: true,
            isActivityNotification: false,
            isNotification: true,
            hasUnreadCount: true,
            count: 12,
            muted: false,
            callType: "video",
        },
        isExpanded: false,
    },
});
