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
import { EventPreviewView, type EventPreviewViewSnapshot } from "./EventPreviewView";

type WrapperProps = EventPreviewViewSnapshot & {
    className?: string;
};

const EventPreviewViewWrapperImpl = ({ className, ...snapshotProps }: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, {});

    return <EventPreviewView vm={vm} className={className} />;
};

const EventPreviewViewWrapper = withViewDocs(EventPreviewViewWrapperImpl, EventPreviewView);

const meta = preview.meta({
    title: "Timeline/EventTile/EventPreviewView",
    component: EventPreviewViewWrapper,
    tags: ["autodocs"],
    args: {
        isVisible: true,
        previewContent: "A short text message preview",
        previewTooltip: "A short text message preview",
    },
});

export const Default = meta.story();

export const WithPrefix = meta.story({
    args: {
        previewContent: (
            <>
                <strong>Image:</strong> city-map.png
            </>
        ),
        previewTooltip: undefined,
    },
});

export const Hidden = meta.story({
    args: {
        isVisible: false,
    },
});
