/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import { fn } from "storybook/test";

import { EmojiPicker } from "./EmojiPicker";

const meta = preview.meta({
    title: "Core/EmojiPicker",
    component: EmojiPicker,
    tags: ["autodocs"],
    globals: {
        // Render emoji using Twemoji, as Element Web does, rather than the platform's emoji font
        rootCss: "app-web",
    },
    args: {
        onChoose: fn(() => true),
        onFinished: fn(),
        onRecordRecent: fn(),
    },
});

export const Default = meta.story();

export const WithRecents = meta.story({
    args: {
        recentEmojis: ["👍", "🎉", "❤️", "🚀"],
    },
});

export const WithSelected = meta.story({
    args: {
        selectedEmojis: new Set(["😀", "🙂"]),
    },
});

export const DisabledEmoji = meta.story({
    // Disable screenshot because it doesn't actually look any different
    tags: ["!snapshot"],
    args: {
        isEmojiDisabled: (unicode: string) => unicode === "😀",
    },
});

export const HideQuickReactions = meta.story({
    args: {
        showQuickReactions: false,
    },
});
