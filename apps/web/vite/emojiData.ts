/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Webpack JSON parser for emojibase's compact emoji data which drops the skin tone variations of each emoji.
 *
 * Nothing in Element Web, the shared components or `@matrix-org/emojibase-bindings` reads `skins`, yet they make
 * up half of the emoji data loaded at startup. Anything wanting skin tones in future must remove this first: unit
 * tests read the unparsed data, so they would still pass.
 *
 * @param source - The contents of `emojibase-data/en/compact.json`.
 * @returns The parsed emoji data, without `skins`.
 */
export function parseEmojiDataWithoutSkins(source: string): object[] {
    const emojis: { skins?: unknown }[] = JSON.parse(source);
    for (const emoji of emojis) {
        delete emoji.skins;
    }
    return emojis;
}
