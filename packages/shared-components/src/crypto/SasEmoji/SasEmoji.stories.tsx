/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import preview from "../../../.storybook/preview";

import { SasEmoji } from "./SasEmoji";

const meta = preview.meta({
    title: "Crypto/SasEmoji",
    component: SasEmoji,
    tags: ["autodocs"],
    args: {
        emoji: ["🍕", "🌽", "🚀", "🔒", "🔧", "🍓", "⌛"],
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/XLWIAB5n8yObYvU0INKPK1/Verification-by-Emoji?node-id=1-2935&t=NrV9JnuItrAyyh53-4",
        },
    },
});

export const Default = meta.story();

export const WorstCaseAlbanian = meta.story({
    globals: {
        language: "sq",
    },
    args: {
        emoji: ["🎅", "🎅", "🎅", "🎅", "🎅", "🎅", "🎅"],
    },
});

export const WorstCaseGerman = meta.story({
    globals: {
        language: "de",
    },
    args: {
        emoji: ["🔧", "🔧", "🔧", "🔧", "🔧", "🔧", "🔧"],
    },
});
