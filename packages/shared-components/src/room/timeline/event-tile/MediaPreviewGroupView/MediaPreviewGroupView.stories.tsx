/*
 * Copyright (c) 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../.storybook/preview";
import React from "react";
import { DocumentIcon, ExpandIcon, DownloadIcon, LinkIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import {
    MediaPreviewGroupPreview,
    type MediaPreviewGroupEntry,
    type MediaPreviewGroupSnapshot,
} from "./MediaPreviewGroupView";
import { MockViewModel } from "../../../../core/viewmodel/MockViewModel";
import demoImage from "../../../../../static/wideImage.png";
import siteLogo from "../../../../../static/element.png";
// Inlined as a data URI, and short enough to be buffered in full the moment it is decoded: the native
// video controls draw a buffered-progress bar, so a clip that is still downloading when the snapshot
// is taken makes the screenshot non-reproducible.
import demoVideo from "../../../../../static/videoPreviewDemo.webm?inline";
import demoAudio from "../../../../../static/audioDemo.ogg";
import { prepareVideosForSnapshot } from "../../../../../.storybook/prepareVideosForSnapshot";

const buttons = [
    { label: "Expand", icon: <ExpandIcon />, onClick: () => ({}) },
    { label: "Download", icon: <DownloadIcon />, onClick: () => ({}) },
];

const textEntry: MediaPreviewGroupEntry = {
    id: "annual-report.pdf",
    type: "text",
    icon: <DocumentIcon />,
    color: "#4200A6",
    header: "annual-report.pdf",
    body: "2.3 MB",
    buttons,
};

const imageEntry: MediaPreviewGroupEntry = {
    id: "screenshot.png",
    type: "image",
    image: demoImage,
    imageAlt: "Screenshot of the dashboard",
    imageSize: "banner",
    icon: <DocumentIcon />,
    color: "#4200A6",
    header: "screenshot.png",
    body: "820 KB",
    buttons,
};

const videoEntry: MediaPreviewGroupEntry = {
    id: "holiday-clip.mp4",
    type: "video",
    video: demoVideo,
    videoSize: "banner",
    icon: <DocumentIcon />,
    color: "#4200A6",
    header: "holiday-clip.mp4",
    body: "12.4 MB",
    buttons,
};

const audioEntry: MediaPreviewGroupEntry = {
    id: "voice-message.mp3",
    type: "audio",
    audio: demoAudio,
    icon: <DocumentIcon />,
    color: "#4200A6",
    header: "voice-message.mp3",
    body: "1.1 MB",
    buttons,
};

const linkPreviewEntry: MediaPreviewGroupEntry = {
    id: "https://techcrunch.com/ai-future",
    type: "image",
    layout: "side",
    image: demoImage,
    imageAlt: "Stacks of newspapers",
    imageSize: "thumbnail",
    header: "The Future of Artificial Intelligence: How AI is Transforming Our Daily Lives",
    headerUrl: "https://techcrunch.com/ai-future",
    body: "Explore how artificial intelligence is revolutionizing everything from healthcare to transportation.",
    footer: "techcrunch.com",
};

const textLinkPreviewEntry: MediaPreviewGroupEntry = {
    id: "https://matrix.org/",
    type: "text",
    layout: "side",
    icon: <LinkIcon />,
    header: "Matrix",
    headerUrl: "https://matrix.org/",
    body: "An open network for secure, decentralised communication",
    footer: "matrix.org",
};

const withEntries = (
    entries: Array<MediaPreviewGroupEntry>,
    collapse?: MediaPreviewGroupSnapshot["collapse"],
): { vm: MockViewModel<MediaPreviewGroupSnapshot> } => ({
    vm: new MockViewModel<MediaPreviewGroupSnapshot>({ entries, collapse }),
});

const meta = preview.meta({
    title: "Room/Timeline/MediaPreviewGroupView/MediaPreviewGroupView",
    component: MediaPreviewGroupPreview,
    tags: ["autodocs"],
    play: ({ canvasElement }) => prepareVideosForSnapshot(canvasElement),
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/sI9A2kV2K4xeiyqJsL7Ey3/Links-and-Files?node-id=728-8112",
        },
    },
});

export const AllTypes = meta.story({
    args: withEntries([textEntry, imageEntry, videoEntry, audioEntry]),
});

export const SingleText = meta.story({
    args: withEntries([textEntry]),
});

export const SingleImage = meta.story({
    args: withEntries([imageEntry]),
});

// The size used by the upload confirmation dialog.
export const SingleTallBannerImage = meta.story({
    args: withEntries([{ ...imageEntry, imageSize: "tallbanner" }]),
});

export const SingleVideo = meta.story({
    args: withEntries([videoEntry]),
});

export const SingleAudio = meta.story({
    args: withEntries([audioEntry]),
});

// Timeline link previews, one per kind: the page's image, the site's logo and text only.
export const LinkPreviews = meta.story({
    args: withEntries([
        { ...linkPreviewEntry, onDismiss: () => ({}) },
        {
            ...linkPreviewEntry,
            id: "https://element.io/",
            image: siteLogo,
            imageAlt: "element.io",
            imageSize: "logo",
            header: "Element",
            headerUrl: "https://element.io/",
            body: "Secure communication for everyone",
            footer: "element.io",
            onDismiss: () => ({}),
        },
        { ...textLinkPreviewEntry, onDismiss: () => ({}) },
    ]),
});

export const Collapsed = meta.story({
    args: withEntries([textEntry, imageEntry], {
        collapsed: true,
        hiddenCount: 3,
        onToggle: () => ({}),
    }),
});

export const Expanded = meta.story({
    args: withEntries([textEntry, imageEntry, videoEntry, audioEntry], {
        collapsed: false,
        hiddenCount: 0,
        onToggle: () => ({}),
    }),
});
