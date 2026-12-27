/*
 * Copyright (c) 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React from "react";
import { DocumentIcon, ExpandIcon, DownloadIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { AudioPreviewTile } from "./MediaPreviewTile";
import demoAudio from "../../../../../../static/audioDemo.ogg";

const meta = preview.meta({
    title: "Room/Timeline/MediaPreviewGroupView/MediaPreviewTile/AudioPreviewTile",
    component: AudioPreviewTile,
    tags: ["autodocs"],
    args: {
        id: "voice-message.mp3",
        type: "audio",
        audio: demoAudio,
        icon: <DocumentIcon />,
        onClick: () => {},
        color: "#4200A6",
        header: "voice-message.mp3",
        body: "1.1 MB",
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

export const ClickableAudio = meta.story({
    args: {
        audioOnClick: () => {},
    },
});

export const WithHeaderUrl = meta.story({
    args: {
        headerUrl: "https://example.com/voice-message.mp3",
    },
});

export const NoButtons = meta.story({
    args: {
        buttons: [],
    },
});
