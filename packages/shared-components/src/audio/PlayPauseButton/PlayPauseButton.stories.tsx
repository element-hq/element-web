/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import { fn } from "storybook/test";

import { PlayPauseButton } from "./PlayPauseButton";

const meta = preview.meta({
    title: "Audio/PlayPauseButton",
    component: PlayPauseButton,
    tags: ["autodocs"],
    args: {
        togglePlay: fn(),
    },
});

export const Default = meta.story();
export const Playing = meta.story({ args: { playing: true } });
export const Disabled = meta.story({ args: { disabled: true } });
