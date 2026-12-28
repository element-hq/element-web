/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import {
    IntegrationManagerInviteView,
    type IntegrationManagerInviteViewActions,
    type IntegrationManagerInviteViewSnapshot,
} from "./IntegrationManagerInviteView";
import { useMockedViewModel } from "../../core/viewmodel";
import { withViewDocs } from "../../../.storybook/withViewDocs";

type WrapperProps = IntegrationManagerInviteViewSnapshot & IntegrationManagerInviteViewActions;

const IntegrationManagerInviteViewWrapperImpl = ({ invite, cancel, ...snapshotProps }: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, { invite, cancel });
    return <IntegrationManagerInviteView vm={vm} />;
};
const IntegrationManagerInviteViewWrapper = withViewDocs(
    IntegrationManagerInviteViewWrapperImpl,
    IntegrationManagerInviteView,
);

const meta = {
    title: "Integrations/IntegrationManagerInviteView",
    component: IntegrationManagerInviteViewWrapper,
    tags: ["autodocs"],
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/MAUsalKv7bRRNKlAAigtNd/Community-contributions---Product-Polish?node-id=419-25173&t=Z4CA18NaUKS64Tv3-0",
        },
    },
    args: {
        userId: "@namebot:server.org",
        displayName: "Bot Title",
        roomName: "RoomName",
        sharesHistory: true,
        encrypted: true,
        loading: false,
        invite: fn(),
        cancel: fn(),
    },
    // The view sits inside a dialog in the app, so constrain it to the width of a dialog's content: 704px wide at most,
    // less 40px of padding on each side.
    decorators: [
        (Story) => (
            <div style={{ width: "624px" }}>
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof IntegrationManagerInviteViewWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The room is unencrypted, but its history visibility lets the invitee read messages sent before they joined. */
export const Unencrypted: Story = {
    args: { encrypted: false },
};

/** The room's history visibility means that the invitee would not get its history, whether encrypted or not. */
export const HistoryNotShared: Story = {
    args: { sharesHistory: false },
};

/** In a narrow window, the buttons stack rather than squeeze their labels onto two lines. */
export const Narrow: Story = {
    decorators: [
        (Story) => (
            <div style={{ width: "360px" }}>
                <Story />
            </div>
        ),
    ],
};

/** The invitee has no display name, so is named by their Matrix ID. */
export const NoDisplayName: Story = {
    args: { displayName: undefined },
};

/** The invitee's profile is still loading. */
export const Loading: Story = {
    args: { loading: true },
};
