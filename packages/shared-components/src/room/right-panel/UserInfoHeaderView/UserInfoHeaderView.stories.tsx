/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type ReactNode } from "react";
import { fn } from "storybook/test";
import { Button } from "@vector-im/compound-web";

import type { Meta, StoryObj } from "@storybook/react-vite";
import {
    UserInfoHeaderView,
    type UserInfoHeaderViewActions,
    type UserInfoHeaderViewSnapshot,
} from "./UserInfoHeaderView";
import { useMockedViewModel } from "../../../core/viewmodel";
import { Flex } from "../../../core/utils/Flex";
import { withViewDocs } from "../../../../.storybook/withViewDocs";
import profile from "../../../../static/profile-pics/profile3.png";

type WrapperProps = UserInfoHeaderViewSnapshot & UserInfoHeaderViewActions & { children?: ReactNode };

const UserInfoHeaderViewWrapperImpl = ({
    onAvatarClick,
    copyUserId,
    children,
    ...snapshotProps
}: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, { onAvatarClick, copyUserId });
    return <UserInfoHeaderView vm={vm}>{children}</UserInfoHeaderView>;
};
const UserInfoHeaderViewWrapper = withViewDocs(UserInfoHeaderViewWrapperImpl, UserInfoHeaderView);

const meta = {
    title: "Room/Right Panel/UserInfoHeaderView",
    component: UserInfoHeaderViewWrapper,
    tags: ["autodocs"],
    argTypes: {
        avatarUrl: { control: "text" },
    },
    args: {
        userId: "@sally:example.org",
        displayName: "Sally Sanderson",
        avatarUrl: profile,
        compactAvatar: false,
        presence: { state: "online", currentlyActive: true },
        timezone: { timezone: "Europe/London", friendly: "09:41 GMT" },
        onAvatarClick: fn(),
        copyUserId: fn().mockResolvedValue(true),
    },
    // The view sits in the right panel in the app, so constrain it to the panel's width.
    decorators: [
        (Story) => (
            <div style={{ width: "320px" }}>
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof UserInfoHeaderViewWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const NoAvatar: Story = {
    args: { avatarUrl: undefined },
};

export const LongName: Story = {
    args: {
        displayName: "Sally Sanderandersonanonanonabibblybobblywooblywobblynobblynom with a name with a very long word",
    },
};

export const WithStatus: Story = {
    args: { status: { emoji: "🏝️", text: "On holiday" } },
};

export const Idle: Story = {
    args: { presence: { state: "idle", lastActiveAgo: 5 * 60 * 1000 } },
};

export const Offline: Story = {
    args: { presence: { state: "offline", lastActiveAgo: 3 * 24 * 60 * 60 * 1000 } },
};

export const Busy: Story = {
    args: { presence: { state: "busy" } },
};

export const Unreachable: Story = {
    args: { presence: { state: "unreachable" } },
};

export const Minimal: Story = {
    args: { presence: undefined, timezone: undefined },
};

export const CompactAvatar: Story = {
    args: { compactAvatar: true },
};

export const WithVerificationSlot: Story = {
    args: {
        // Stands in for the verification section, which centres itself in the app.
        children: (
            <Flex justify="center">
                <Button kind="tertiary" size="md">
                    Verify User
                </Button>
            </Flex>
        ),
    },
};
