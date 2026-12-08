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
import {
    ThreadSummaryView,
    type ThreadMessagePreviewViewSnapshot,
    type ThreadSummaryViewActions,
    type ThreadSummaryViewSnapshot,
} from "./ThreadSummaryView";

type WrapperProps = Omit<ThreadSummaryViewSnapshot, "previewVm"> &
    Partial<ThreadSummaryViewActions> & {
        preview: ThreadMessagePreviewViewSnapshot;
    };

const ThreadSummaryViewWrapperImpl = ({ onClick, preview, ...snapshotProps }: Readonly<WrapperProps>): JSX.Element => {
    const previewVm = useMockedViewModel(preview, {});
    const vm = useMockedViewModel(
        {
            ...snapshotProps,
            previewVm,
        },
        {
            onClick: onClick ?? fn(),
        },
    );

    return <ThreadSummaryView vm={vm} />;
};

const ThreadSummaryViewWrapper = withViewDocs(ThreadSummaryViewWrapperImpl, ThreadSummaryView);

const defaultPreview: ThreadMessagePreviewViewSnapshot = {
    isVisible: true,
    avatar: {
        id: "@alice:example.org",
        name: "Alice",
        label: "User avatar",
    },
    showDisplayName: true,
    senderName: "Alice",
    previewContent: "Can you review the draft?",
    previewTooltip: "Can you review the draft?",
};

const meta = preview.meta({
    title: "Timeline/Timeline Event/ThreadSummary",
    component: ThreadSummaryViewWrapper,
    tags: ["autodocs"],
    args: {
        isVisible: true,
        replyCountLabel: "3 replies",
        openThreadLabel: "Open thread",
        notificationIndicator: undefined,
        narrow: false,
        preview: defaultPreview,
    },
});

export const Default = meta.story();

export const Narrow = meta.story({
    args: {
        replyCountLabel: "3",
        narrow: true,
        preview: {
            ...defaultPreview,
            showDisplayName: false,
        },
    },
});

export const WithNotification = meta.story({
    args: {
        notificationIndicator: "critical",
    },
});

export const DecryptionFailure = meta.story({
    args: {
        preview: {
            ...defaultPreview,
            previewContent: "Unable to decrypt message",
            previewTooltip: "Unable to decrypt message",
        },
    },
});

export const Hidden = meta.story({
    args: {
        isVisible: false,
    },
});
