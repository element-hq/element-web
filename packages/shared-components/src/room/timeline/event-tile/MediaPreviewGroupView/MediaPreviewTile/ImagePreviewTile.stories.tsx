/*
 * Copyright (c) 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React from "react";
import { DocumentIcon, ExpandIcon, DownloadIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { ImagePreviewTile } from "./MediaPreviewTile";
import demoImage from "../../../../../../static/wideImage.png";

const meta = preview.meta({
    title: "Room/Timeline/MediaPreviewGroupView/MediaPreviewTile/ImagePreviewTile",
    component: ImagePreviewTile,
    tags: ["autodocs"],
    args: {
        id: "annual-report.pdf",
        type: "image",
        image: demoImage,
        imageAlt: "Screenshot of the annual report cover page",
        imageSize: "banner",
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

export const Uncollapsed = meta.story({
    args: {
        imageSize: "full",
    },
});

export const TallBanner = meta.story({
    args: {
        imageSize: "tallbanner",
    },
});

export const ClickableUncollapsedImage = meta.story({
    args: {
        imageSize: "full",
        imageOnClick: () => {},
    },
});

export const WithHeaderUrl = meta.story({
    args: {
        headerUrl: "https://example.com/annual-report.pdf",
    },
});

export const ClickableImage = meta.story({
    args: {
        imageOnClick: () => {},
    },
});

export const NoButtons = meta.story({
    args: {
        buttons: [],
    },
});
