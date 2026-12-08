/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import {
    WidgetCapabilitiesPromptView,
    type WidgetCapabilitiesPromptViewActions,
    type WidgetCapabilitiesPromptViewSnapshot,
} from "./WidgetCapabilitiesPromptView";
import { CapabilityGroup } from "./CapabilityGroup";
import { useMockedViewModel } from "../../core/viewmodel";
import { withViewDocs } from "../../../.storybook/withViewDocs";

type WrapperProps = WidgetCapabilitiesPromptViewSnapshot & WidgetCapabilitiesPromptViewActions;

const WidgetCapabilitiesPromptViewWrapperImpl = ({
    toggleCapability,
    setRememberSelection,
    approve,
    declineAll,
    ...snapshotProps
}: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, { toggleCapability, setRememberSelection, approve, declineAll });
    return <WidgetCapabilitiesPromptView vm={vm} />;
};
const WidgetCapabilitiesPromptViewWrapper = withViewDocs(
    WidgetCapabilitiesPromptViewWrapperImpl,
    WidgetCapabilitiesPromptView,
);

const meta = {
    title: "Widgets/WidgetCapabilitiesPromptView",
    component: WidgetCapabilitiesPromptViewWrapper,
    tags: ["autodocs"],
    args: {
        groups: [
            {
                id: CapabilityGroup.RoomSettings,
                capabilities: [
                    {
                        id: "org.matrix.msc2762.send.state_event:m.room.power_levels",
                        label: "Change the permissions of users in this room",
                        highRisk: true,
                        approved: true,
                    },
                    {
                        id: "org.matrix.msc2762.receive.state_event:m.room.topic",
                        label: "See when the topic changes in this room",
                        approved: true,
                    },
                ],
            },
            {
                id: CapabilityGroup.Rooms,
                capabilities: [
                    {
                        id: "org.matrix.msc2762.timeline:*",
                        label: "Use these permissions in any room you are joined or invited to",
                        highRisk: true,
                        approved: true,
                    },
                ],
            },
            {
                id: CapabilityGroup.Messages,
                capabilities: [
                    {
                        id: "org.matrix.msc2762.send.event:m.room.message#m.text",
                        label: "Send text messages as you in this room",
                        approved: true,
                    },
                    {
                        id: "org.matrix.msc2762.receive.event:m.room.message",
                        label: "See messages posted to this room",
                        approved: true,
                    },
                ],
            },
            {
                id: CapabilityGroup.Other,
                capabilities: [
                    {
                        id: "org.matrix.msc2762.send.event:net.widget_echo",
                        label: (
                            <>
                                Send <strong>net.widget_echo</strong> events as you in this room
                            </>
                        ),
                        approved: true,
                    },
                    {
                        id: "org.matrix.msc2762.receive.state_event:org.example.state#@alice:example.com",
                        label: (
                            <>
                                See <strong>org.example.state</strong> events posted to this room
                            </>
                        ),
                        description: (
                            <>
                                with state key <code>@alice:example.com</code>
                            </>
                        ),
                        approved: true,
                    },
                ],
            },
        ],
        rememberSelection: true,
        brand: "Element",
        toggleCapability: fn(),
        setRememberSelection: fn(),
        approve: fn(),
        declineAll: fn(),
    },
    // The view sits inside a dialog in the app, so constrain it to a dialog's width.
    decorators: [
        (Story) => (
            <div style={{ width: "640px" }}>
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof WidgetCapabilitiesPromptViewWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const SomeDeclined: Story = {
    args: {
        groups: meta.args.groups.map((group) => ({
            ...group,
            capabilities: group.capabilities.map((capability, index) => ({
                ...capability,
                approved: index % 2 === 0,
            })),
        })),
    },
};

export const NotRemembered: Story = {
    args: { rememberSelection: false },
};
