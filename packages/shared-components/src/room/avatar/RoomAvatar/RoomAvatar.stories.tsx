/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";
import { useMockedViewModel } from "../../../core/viewmodel";
import avatarUrl from "../../../../static/element.png";
import { withViewDocs } from "../../../../.storybook/withViewDocs";
import { RoomAvatarView, type RoomAvatarViewActions, type RoomAvatarViewSnapshot } from "./RoomAvatarView";

type WrapperProps = RoomAvatarViewSnapshot & Partial<RoomAvatarViewActions>;

const RoomAvatarViewWrapperImpl = ({ onClick, ...snapshotProps }: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, {
        onClick: onClick ?? fn(),
    });

    return <RoomAvatarView vm={vm} />;
};

const RoomAvatarViewWrapper = withViewDocs(RoomAvatarViewWrapperImpl, RoomAvatarView);

const meta = preview.meta({
    title: "Room/RoomAvatar",
    component: RoomAvatarViewWrapper,
    tags: ["autodocs"],
    args: {
        size: "36px",
        name: "Test Room",
        idName: "!room:example.com",
        urls: [],
        type: "round",
        isClickable: false,
    },
});

export const Default = meta.story();

export const WithAvatar = meta.story({
    args: {
        urls: [avatarUrl],
    },
});

export const SpaceRoom = meta.story({
    args: {
        type: "square",
        name: "My Space",
        idName: "!space:example.com",
    },
});

export const Clickable = meta.story({
    args: {
        isClickable: true,
        urls: [avatarUrl],
    },
});

export const LargeAvatar = meta.story({
    args: {
        size: "80px",
        name: "Big Room",
        idName: "!bigroom:example.com",
    },
});
