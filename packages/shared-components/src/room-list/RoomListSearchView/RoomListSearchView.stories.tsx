/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";
import {
    RoomListSearchView,
    type RoomListSearchViewActions,
    type RoomListSearchViewSnapshot,
} from "./RoomListSearchView";
import { useMockedViewModel } from "../../core/viewmodel";
import { withViewDocs } from "../../../.storybook/withViewDocs";

type RoomListSearchProps = RoomListSearchViewSnapshot & RoomListSearchViewActions;

const RoomListSearchViewWrapperImpl = ({
    onSearchClick,
    onDialPadClick,
    onExploreClick,
    ...rest
}: RoomListSearchProps): JSX.Element => {
    const vm = useMockedViewModel(rest, {
        onSearchClick,
        onDialPadClick,
        onExploreClick,
    });
    return <RoomListSearchView vm={vm} />;
};
const RoomListSearchViewWrapper = withViewDocs(RoomListSearchViewWrapperImpl, RoomListSearchView);

const meta = preview.meta({
    title: "Room List/RoomListSearchView",
    component: RoomListSearchViewWrapper,
    tags: ["autodocs"],
    args: {
        displayExploreButton: true,
        displayDialButton: false,
        searchShortcut: "⌘ K",
        onSearchClick: fn(),
        onDialPadClick: fn(),
        onExploreClick: fn(),
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/vlmt46QDdE4dgXDiyBJXqp/ER-33-Left-Panel-2025?node-id=98-1979&t=vafb4zoYMNLRuAbh-4",
        },
    },
});

export const Default = meta.story();

export const WithDialPad = meta.story({
    args: {
        displayDialButton: true,
    },
});

export const WithoutExplore = meta.story({
    args: {
        displayExploreButton: false,
    },
});

export const AllButtons = meta.story({
    args: {
        displayExploreButton: true,
        displayDialButton: true,
        searchShortcut: "⌘ K",
    },
});
