/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import preview from "../../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";

import { SelectionBarView, type SelectionBarViewActions, type SelectionBarViewSnapshot } from "./SelectionBarView";
import { useMockedViewModel } from "../../../core/viewmodel";
import { withViewDocs } from "../../../../.storybook/withViewDocs";

type SelectionBarProps = Omit<SelectionBarViewSnapshot, "timedToastViewModel"> &
    SelectionBarViewActions & {
        /** Whether the limit toast is showing. */
        isLimitToastVisible: boolean;
    };

const SelectionBarViewWrapperImpl = ({
    onCancelClick,
    onForwardClick,
    isLimitToastVisible,
    ...rest
}: SelectionBarProps): JSX.Element => {
    const timedToastViewModel = useMockedViewModel(
        { message: "Maximum messages selected", isActive: isLimitToastVisible },
        {},
    );
    const vm = useMockedViewModel({ ...rest, timedToastViewModel }, { onCancelClick, onForwardClick });
    return <SelectionBarView vm={vm} />;
};
const SelectionBarViewWrapper = withViewDocs(SelectionBarViewWrapperImpl, SelectionBarView);

const meta = preview.meta({
    title: "Room/Multi-select/SelectionBarView",
    component: SelectionBarViewWrapper,
    tags: ["autodocs"],
    args: {
        count: 4,
        isLimitToastVisible: false,
        onCancelClick: fn(),
        onForwardClick: fn(),
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/yOgsviyHVkMjA3lEZZlTwh/Multi-select-and-Forward?node-id=391-20322",
        },
    },
});

export const Default = meta.story();

export const OneSelected = meta.story({
    args: {
        count: 1,
    },
});

export const NothingSelected = meta.story({
    args: {
        count: 0,
    },
});

/** As in the right panel, where the bar is narrow. */
export const Narrow = meta.story({
    args: {
        count: 2,
    },
    decorators: [
        (Story) => (
            <div style={{ width: "321px" }}>
                <Story />
            </div>
        ),
    ],
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/yOgsviyHVkMjA3lEZZlTwh/Multi-select-and-Forward?node-id=516-69283",
        },
    },
});

/** The user tried to select more messages than allowed. The toast floats above the bar, over the timeline. */
export const LimitReached = meta.story({
    args: {
        count: 10,
        isLimitToastVisible: true,
    },
    decorators: [
        (Story) => (
            // Room above the bar for the toast.
            <div style={{ paddingTop: "80px" }}>
                <Story />
            </div>
        ),
    ],
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/yOgsviyHVkMjA3lEZZlTwh/Multi-select-and-Forward?node-id=78-42238",
        },
    },
});
