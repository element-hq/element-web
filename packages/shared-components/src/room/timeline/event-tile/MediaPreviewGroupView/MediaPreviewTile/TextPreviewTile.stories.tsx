/*
 * Copyright (c) 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React from "react";
import { DocumentIcon, ExpandIcon, DownloadIcon, LinkIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { TextPreviewTile } from "./MediaPreviewTile";

const meta = preview.meta({
    title: "Room/Timeline/MediaPreviewGroupView/MediaPreviewTile/TextPreviewTile",
    component: TextPreviewTile,
    tags: ["autodocs"],
    args: {
        id: "annual-report.pdf",
        type: "text",
        icon: <DocumentIcon />,
        onClick: () => {},
        color: "#4200A6",
        header: "annual-report.pdf",
        body: "2.3 MB",
        buttons: [
            { label: "Expand", icon: <ExpandIcon />, onClick: () => ({}) },
            { label: "Download", icon: <DownloadIcon />, onClick: () => ({}) },
        ],
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/sI9A2kV2K4xeiyqJsL7Ey3/Links-and-Files?node-id=728-8112",
        },
    },
});

export const Default = meta.story();

export const WithHeaderUrl = meta.story({
    args: {
        headerUrl: "https://example.com/annual-report.pdf",
    },
});

export const NoButtons = meta.story({
    args: {
        buttons: [],
    },
});

export const ClickableIcon = meta.story({
    args: {
        onClick: () => {},
    },
});

// Timeline link preview without an image.
export const LinkPreview = meta.story({
    args: {
        layout: "side",
        header: "The Future of Artificial Intelligence: How AI is Transforming Our Daily Lives",
        headerUrl: "https://techcrunch.com/ai-future",
        body: "Explore how artificial intelligence is revolutionizing everything from healthcare to transportation.",
        footer: "techcrunch.com",
        icon: <LinkIcon />,
        buttons: [],
    },
});
