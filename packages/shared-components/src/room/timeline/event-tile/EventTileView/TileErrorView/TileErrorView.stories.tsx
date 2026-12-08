/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type ComponentProps, type JSX } from "react";
import { fn } from "storybook/test";

import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { TileErrorView, type TileErrorViewActions, type TileErrorViewSnapshot } from "./TileErrorView";

type WrapperProps = TileErrorViewSnapshot &
    Partial<TileErrorViewActions> &
    Omit<ComponentProps<typeof TileErrorView>, "vm">;

const TileErrorViewWrapperImpl = ({
    className,
    onBugReportClick = fn(),
    onViewSourceClick = fn(),
    ...snapshotProps
}: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, {
        onBugReportClick,
        onViewSourceClick,
    });

    return <TileErrorView vm={vm} className={className} />;
};

const TileErrorViewWrapper = withViewDocs(TileErrorViewWrapperImpl, TileErrorView);

const meta = preview.meta({
    title: "Timeline/Timeline Event/TileErrorView",
    component: TileErrorViewWrapper,
    tags: ["autodocs"],
    decorators: [
        (Story): JSX.Element => (
            <ul>
                <Story />
            </ul>
        ),
    ],
    args: {
        message: "Can't load this message",
        eventType: "m.room.message",
        bugReportCtaLabel: "Submit debug logs",
        viewSourceCtaLabel: "View source",
    },
});
export const Default = meta.story();

export const BubbleLayout = meta.story({
    globals: {
        eventLayout: "bubble",
    },
});

export const WithoutActions = meta.story({
    args: {
        bugReportCtaLabel: undefined,
        viewSourceCtaLabel: undefined,
    },
});
