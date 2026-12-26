/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type JSX } from "react";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { HiddenBodyView, type HiddenBodyViewSnapshot } from "./HiddenBodyView";

type HiddenBodyViewProps = HiddenBodyViewSnapshot;

const HiddenBodyViewWrapperImpl = ({
    className,
    ...rest
}: HiddenBodyViewProps & { className?: string }): JSX.Element => {
    const vm = useMockedViewModel(rest, {});

    return <HiddenBodyView vm={vm} className={className} />;
};

const HiddenBodyViewWrapper = withViewDocs(HiddenBodyViewWrapperImpl, HiddenBodyView);

const meta = preview.meta({
    title: "Timeline/Timeline Body/HiddenBodyView",
    component: HiddenBodyViewWrapper,
    tags: ["autodocs"],
    args: {
        reason: undefined,
    },
});

export const Default = meta.story();

export const WithReason = meta.story({
    args: {
        reason: "spam",
    },
});

/** The message takes the line height of the timeline layout around it, 18px in the bubble layout. */
export const InBubbleLayout = meta.story({
    args: {
        reason: "spam, sent many times to every room of the space",
    },
    decorators: [
        (Story) => (
            <div style={{ lineHeight: "18px", width: "240px" }}>
                <Story />
            </div>
        ),
    ],
});
