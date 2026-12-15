/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";

import {
    RoomListHeaderView,
    type RoomListHeaderViewActions,
    type RoomListHeaderViewSnapshot,
} from "./RoomListHeaderView";
import { useMockedViewModel } from "../../core/viewmodel";
import { withViewDocs } from "../../../.storybook/withViewDocs";
import { defaultSnapshot } from "./default-snapshot";

type RoomListHeaderProps = RoomListHeaderViewSnapshot & RoomListHeaderViewActions;

const RoomListHeaderViewWrapperImpl = ({
    createChatRoom,
    createRoom,
    createVideoRoom,
    openSpaceHome,
    openSpaceSettings,
    inviteInSpace,
    openSpacePreferences,
    sort,
    toggleMessagePreview,
    createSection,
    collapseOrExpandSections,
    closeSectionReleaseAnnouncement,
    ...rest
}: RoomListHeaderProps): JSX.Element => {
    const vm = useMockedViewModel(rest, {
        createChatRoom,
        createRoom,
        createVideoRoom,
        openSpaceHome,
        openSpaceSettings,
        inviteInSpace,
        sort,
        openSpacePreferences,
        toggleMessagePreview,
        createSection,
        collapseOrExpandSections,
        closeSectionReleaseAnnouncement,
    });
    return <RoomListHeaderView vm={vm} />;
};
const RoomListHeaderViewWrapper = withViewDocs(RoomListHeaderViewWrapperImpl, RoomListHeaderView);

const meta = preview.meta({
    title: "Room List/RoomListHeaderView",
    component: RoomListHeaderViewWrapper,
    tags: ["autodocs"],
    args: {
        ...defaultSnapshot,
        createChatRoom: fn(),
        createRoom: fn(),
        createVideoRoom: fn(),
        openSpaceHome: fn(),
        openSpaceSettings: fn(),
        inviteInSpace: fn(),
        sort: fn(),
        openSpacePreferences: fn(),
        toggleMessagePreview: fn(),
        createSection: fn(),
        collapseOrExpandSections: fn(),
        closeSectionReleaseAnnouncement: fn(),
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/vlmt46QDdE4dgXDiyBJXqp/ER-33-Left-Panel?node-id=2925-19173",
        },
    },
});
export const Default = meta.story();

export const NoSpaceMenu = meta.story({
    args: {
        displaySpaceMenu: false,
    },
});

export const LongTitle = meta.story({
    decorators: [
        (Story) => (
            <div style={{ width: "200px" }}>
                <Story />
            </div>
        ),
    ],
    args: {
        title: "Loooooooooooooooooooooooooooooooooooooong title",
    },
});

export const CollapseSections = meta.story({
    args: {
        collapseSections: "collapse",
    },
});

export const ExpandSections = meta.story({
    args: {
        collapseSections: "expand",
    },
});

export const DisplaySectionReleaseAnnouncement = meta.story({
    decorators: [
        (Story) => (
            <div style={{ width: "300px" }}>
                <Story />
            </div>
        ),
    ],
    args: {
        displaySectionReleaseAnnouncement: true,
    },
    parameters: {
        a11y: {
            config: {
                rules: [
                    {
                        // compound-web's ReleaseAnnouncement renders its header as <h3>,
                        // which jumps from RoomListHeaderView's <h1> ("Rooms").
                        id: "heading-order",
                        enabled: false,
                    },
                ],
            },
        },
    },
});

export const SectionsDisabled = meta.story({
    args: {
        areSectionsEnabled: false,
    },
});

export const NoComposeMenu = meta.story({
    args: {
        canCreateRoom: false,
        canCreateVideoRoom: false,
        areSectionsEnabled: false,
    },
});
