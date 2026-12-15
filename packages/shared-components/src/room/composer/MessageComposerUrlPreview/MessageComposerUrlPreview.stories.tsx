/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React, { type JSX, useState } from "react";
import { fn } from "storybook/test";

import siteIconFile from "../../../../static/element.png";
import wideImageFile from "../../../../static/wideImage.png";
import tallImageFile from "../../../../static/tallImage.png";
import {
    type MessageComposerUrlPreviewSnapshotEntry,
    MessageComposerUrlPreviewView,
    type MessageComposerUrlPreviewSnapshot,
} from "./MessageComposerUrlPreview";
import { useMockedViewModel } from "../../../core/viewmodel";
import { withViewDocs } from "../../../../.storybook/withViewDocs";

type MessageComposerUrlPreviewWrapperProps = Pick<MessageComposerUrlPreviewSnapshot, "entries"> & {
    /**
     * Set to render the remove buttons and the "Clear all" button, as the app does.
     */
    removePreview?: (url: string) => void;
    /**
     * Whether the cards start hidden.
     */
    collapsed?: boolean;
    /**
     * Set to render the collapse button, as the app does. The story keeps the collapsed state itself.
     */
    toggleCollapsed?: () => void;
    /**
     * Set to limit the cards to the first few, with a button to show the rest, as the app does. The story keeps
     * the shown state itself.
     */
    togglePreviewLimit?: () => void;
};

const MessageComposerUrlPreviewViewWrapperImpl = ({
    removePreview,
    entries,
    collapsed: initiallyCollapsed = false,
    toggleCollapsed,
    togglePreviewLimit,
}: MessageComposerUrlPreviewWrapperProps): JSX.Element | null => {
    const [collapsed, setCollapsed] = useState(initiallyCollapsed);
    const [showAllPreviews, setShowAllPreviews] = useState(false);
    const vm = useMockedViewModel(
        {
            entries,
            content: entries.map((entry) => entry.matched_url).join(" "),
            contentLinks: new Set(entries.map((entry) => entry.matched_url)),
            isModified: false,
            showAllPreviews,
        },
        {},
    );
    return (
        <div style={{ maxWidth: 480 }}>
            <MessageComposerUrlPreviewView
                vm={vm}
                removePreview={removePreview}
                collapsed={collapsed}
                toggleCollapsed={
                    toggleCollapsed &&
                    (() => {
                        toggleCollapsed();
                        setCollapsed(!collapsed);
                    })
                }
                togglePreviewLimit={
                    togglePreviewLimit &&
                    (() => {
                        togglePreviewLimit();
                        setShowAllPreviews(!showAllPreviews);
                    })
                }
            />
        </div>
    );
};

const MessageComposerUrlPreviewViewWrapper = withViewDocs(
    MessageComposerUrlPreviewViewWrapperImpl,
    MessageComposerUrlPreviewView,
);

const meta = preview.meta({
    title: "Composer/MessageComposerUrlPreview",
    component: MessageComposerUrlPreviewViewWrapper,
    tags: ["autodocs"],
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/sI9A2kV2K4xeiyqJsL7Ey3/Link-Previews?node-id=243-8476&t=NNrkR2fxEeVenjbU-0",
        },
    },
});

const imageEntry = {
    status: "loaded",
    matched_url: "https://www.bbc.co.uk/news/business-56559073",
    include: true,
    preview: {
        title: "UK economy rebounds as Covid restrictions ease",
        description: "The economy grew faster than expected in March.",
        link: "https://www.bbc.co.uk/news/business-56559073",
        siteName: "BBC News",
        showTooltipOnLink: false,
        image: {
            imageThumb: wideImageFile,
            imageFull: wideImageFile,
            alt: "",
            playable: false,
            mxcImageFull: "mxc://server/wide",
        },
    },
} satisfies MessageComposerUrlPreviewSnapshotEntry;

const logoEntry = {
    status: "loaded",
    matched_url: "https://github.com/element-hq/element-web/issues/12490",
    include: true,
    preview: {
        title: "filepanel is missing entries · Issue #12490",
        link: "https://github.com/element-hq/element-web/issues/12490",
        siteName: "GitHub",
        showTooltipOnLink: false,
        siteIcon: siteIconFile,
    },
} satisfies MessageComposerUrlPreviewSnapshotEntry;

const tallImageEntry = {
    status: "loaded",
    matched_url: "https://nextcloud.com/s/frog",
    include: true,
    preview: {
        title: "Frog.jpg",
        link: "https://nextcloud.com/s/frog",
        siteName: "Nextcloud",
        showTooltipOnLink: false,
        image: {
            imageThumb: tallImageFile,
            imageFull: tallImageFile,
            alt: "",
            playable: false,
            mxcImageFull: "mxc://server/tall",
        },
    },
} satisfies MessageComposerUrlPreviewSnapshotEntry;

const plainEntry = {
    status: "loaded",
    matched_url: "https://matrix.org",
    include: true,
    preview: {
        title: "Matrix.org",
        link: "https://matrix.org",
        siteName: "matrix.org",
        showTooltipOnLink: false,
    },
} satisfies MessageComposerUrlPreviewSnapshotEntry;

export const Default = meta.story({
    args: {
        entries: [imageEntry],
    },
});

/**
 * One card per link: a preview image, a site logo, and a link with neither.
 */
export const MultipleLinks = meta.story({
    args: {
        entries: [imageEntry, logoEntry, tallImageEntry, plainEntry],
    },
});

export const WithLongTitle = meta.story({
    args: {
        entries: [
            {
                ...logoEntry,
                preview: {
                    ...logoEntry.preview,
                    title: "A very long title which does not fit on one line and so is cut off with an ellipsis at the end",
                },
            },
        ],
    },
});

export const LoadingAndFailed = meta.story({
    args: {
        entries: [
            imageEntry,
            {
                status: "loading",
                matched_url: "https://element.io",
                include: true,
            },
            {
                status: "failed",
                matched_url: "https://example.com",
                include: true,
            },
        ],
    },
});

/**
 * Passing `removePreview` and `toggleCollapsed`, as the app does, adds a remove button to each card, and a
 * "Clear all" button and a collapse button to the heading.
 */
export const WithRemoveButtons = meta.story({
    args: {
        entries: [imageEntry, logoEntry, tallImageEntry],
        removePreview: fn(),
        toggleCollapsed: fn(),
    },
});

/**
 * Collapsed, only the heading is shown. The collapse button points up to show the cards again.
 */
export const Collapsed = meta.story({
    args: {
        ...WithRemoveButtons.input.args,
        collapsed: true,
    },
});

/**
 * With more than three links, as the app shows them: only the first three cards, with a button to show the rest.
 */
export const ManyLinks = meta.story({
    args: {
        entries: [
            imageEntry,
            logoEntry,
            tallImageEntry,
            plainEntry,
            {
                status: "failed",
                matched_url: "https://example.com",
                include: true,
            },
        ],
        removePreview: fn(),
        toggleCollapsed: fn(),
        togglePreviewLimit: fn(),
    },
});
