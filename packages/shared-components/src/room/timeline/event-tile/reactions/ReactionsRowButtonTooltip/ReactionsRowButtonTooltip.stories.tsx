/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type JSX, type PropsWithChildren } from "react";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import {
    ReactionsRowButtonTooltipView,
    type ReactionsRowButtonTooltipViewSnapshot,
} from "./ReactionsRowButtonTooltipView";

type WrapperProps = ReactionsRowButtonTooltipViewSnapshot & PropsWithChildren;

const ReactionsRowButtonTooltipViewWrapperImpl = ({ children, ...snapshotProps }: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, {});
    return <ReactionsRowButtonTooltipView vm={vm}>{children}</ReactionsRowButtonTooltipView>;
};
const ReactionsRowButtonTooltipViewWrapper = withViewDocs(
    ReactionsRowButtonTooltipViewWrapperImpl,
    ReactionsRowButtonTooltipView,
);

const meta = preview.meta({
    title: "Timeline/Timeline Reaction/ReactionsRowButtonTooltip",
    component: ReactionsRowButtonTooltipViewWrapper,
    tags: ["autodocs"],
    argTypes: {
        formattedSenders: { control: "text" },
        caption: { control: "text" },
    },
    args: {
        children: <button>👍 3</button>,
    },
});

export const Default = meta.story({
    args: {
        formattedSenders: "Alice, Bob and Charlie",
        caption: ":thumbsup:",
        tooltipOpen: true,
    },
});

export const ManySenders = meta.story({
    args: {
        formattedSenders: "Alice, Bob, Charlie, David, Eve, Frank and 2 others",
        caption: ":heart:",
        children: <button>❤️ 8</button>,
        tooltipOpen: true,
    },
});

export const WithoutCaption = meta.story({
    args: {
        formattedSenders: "Alice and Bob",
        caption: undefined,
        children: <button>🎉 2</button>,
        tooltipOpen: true,
    },
});

export const NoTooltip = meta.story({
    args: {
        formattedSenders: undefined,
        caption: undefined,
        children: <button>👍 1</button>,
    },
});
