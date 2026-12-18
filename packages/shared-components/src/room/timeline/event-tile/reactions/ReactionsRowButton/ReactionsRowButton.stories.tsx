/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { type ReactionsRowButtonTooltipViewSnapshot } from "../ReactionsRowButtonTooltip";
import {
    ReactionsRowButtonView,
    type ReactionsRowButtonViewSnapshot,
    type ReactionsRowButtonViewActions,
} from "./ReactionsRowButtonView";

type WrapperProps = Omit<ReactionsRowButtonViewSnapshot, "tooltipVm"> &
    Partial<ReactionsRowButtonViewActions> & {
        ariaLabel?: string;
        tooltipFormattedSenders?: ReactionsRowButtonTooltipViewSnapshot["formattedSenders"];
        tooltipCaption?: ReactionsRowButtonTooltipViewSnapshot["caption"];
        tooltipOpen?: ReactionsRowButtonTooltipViewSnapshot["tooltipOpen"];
    };

const ReactionsRowButtonViewWrapperImpl = ({
    tooltipFormattedSenders,
    tooltipCaption,
    tooltipOpen,
    onClick,
    setHoveredOrFocused,
    ...snapshotProps
}: WrapperProps): JSX.Element => {
    const tooltipVm = useMockedViewModel(
        {
            formattedSenders: tooltipFormattedSenders,
            caption: tooltipCaption,
            tooltipOpen,
        },
        {},
    );

    const vm = useMockedViewModel(
        {
            ...snapshotProps,
            tooltipVm,
        },
        {
            onClick: onClick ?? fn(),
            setHoveredOrFocused: setHoveredOrFocused ?? fn(),
        },
    );

    return <ReactionsRowButtonView vm={vm} />;
};

const ReactionsRowButtonViewWrapper = withViewDocs(ReactionsRowButtonViewWrapperImpl, ReactionsRowButtonView);

const meta = preview.meta({
    title: "Timeline/Timeline Reaction/ReactionsRowButton",
    component: ReactionsRowButtonViewWrapper,
    tags: ["autodocs"],
    args: {
        content: "👍",
        count: 2,
        ariaLabel: "Alice and Bob reacted with 👍",
        isSelected: false,
        isDisabled: false,
        imageSrc: undefined,
        imageAlt: undefined,
        tooltipFormattedSenders: undefined,
        tooltipCaption: undefined,
        tooltipOpen: true,
    },
});

export const Default = meta.story();

export const Selected = meta.story({
    args: {
        isSelected: true,
    },
});

export const WithTooltip = meta.story({
    args: {
        count: 3,
        tooltipFormattedSenders: "Alice, Bob and Charlie",
        tooltipCaption: ":thumbsup:",
        tooltipOpen: true,
    },
});
