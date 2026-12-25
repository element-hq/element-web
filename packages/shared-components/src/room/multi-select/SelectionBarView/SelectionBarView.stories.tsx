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

type SelectionBarProps = SelectionBarViewSnapshot & SelectionBarViewActions;

const SelectionBarViewWrapperImpl = ({ onCancelClick, onForwardClick, ...rest }: SelectionBarProps): JSX.Element => {
    const vm = useMockedViewModel(rest, { onCancelClick, onForwardClick });
    return <SelectionBarView vm={vm} />;
};
const SelectionBarViewWrapper = withViewDocs(SelectionBarViewWrapperImpl, SelectionBarView);

const meta = preview.meta({
    title: "Room/Multi-select/SelectionBarView",
    component: SelectionBarViewWrapper,
    tags: ["autodocs"],
    args: {
        count: 4,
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
