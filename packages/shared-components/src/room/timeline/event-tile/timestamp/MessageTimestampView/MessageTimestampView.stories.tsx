/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type ReactNode } from "react";
import { expect, userEvent, within } from "storybook/test";
import {
    MessageTimestampView,
    type MessageTimestampViewActions,
    type MessageTimestampViewSnapshot,
} from "./MessageTimestampView";
import { useMockedViewModel } from "../../../../../core/viewmodel/useMockedViewModel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";

type MessageTimestampProps = MessageTimestampViewSnapshot & MessageTimestampViewActions;
const MessageTimestampWrapperImpl = ({
    onClick,
    onContextMenu,
    className,
    ...rest
}: MessageTimestampProps & { className?: string }): ReactNode => {
    const vm = useMockedViewModel(rest, {
        onClick,
        onContextMenu,
    });
    return <MessageTimestampView vm={vm} className={className} />;
};
const MessageTimestampWrapper = withViewDocs(MessageTimestampWrapperImpl, MessageTimestampView);

const meta = preview.meta({
    title: "Timeline/Timeline Meta/MessageTimestampView",
    component: MessageTimestampWrapper,
    tags: ["autodocs"],
    args: {
        ts: "04:58",
        tsSentAt: "Thu, 17 Nov 2022, 4:58:32 pm",
        tsReceivedAt: "",
        inhibitTooltip: false,
        className: "",
        href: "",
    },
});

export const Default = meta.story({
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        await userEvent.hover(canvas.getByText("04:58"));
        await expect(within(canvasElement.ownerDocument.body).findByRole("tooltip")).resolves.toBeInTheDocument();
    },
});

export const HasTsReceivedAt = meta.story({
    args: {
        tsReceivedAt: "Thu, 17 Nov 2022, 4:58:33 pm",
    },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        await userEvent.hover(canvas.getByText("04:58"));
        await expect(within(canvasElement.ownerDocument.body).findByRole("tooltip")).resolves.toBeInTheDocument();
    },
});

export const HasInhibitTooltip = meta.story({
    args: {
        inhibitTooltip: true,
    },
});

export const HasHref = meta.story({
    args: {
        href: "~",
    },
});

export const HasActions = meta.story({
    args: {
        onClick: () => console.log("Clicked message timestamp"),
        onContextMenu: () => console.log("Context menu on message timestamp"),
    },
});
