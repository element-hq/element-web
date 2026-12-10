/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect } from "vitest";

import { createOggOpusBuffer } from "test-utils/audio";
import { getOggOpusDurationSeconds } from "./oggOpusDuration";

describe("getOggOpusDurationSeconds", () => {
    it("reads the duration of the file", () => {
        expect(getOggOpusDurationSeconds(createOggOpusBuffer(42))).toEqual(42);
    });

    it("counts the audio of the packets when the file declares a shorter duration", () => {
        expect(getOggOpusDurationSeconds(createOggOpusBuffer(2 * 60 * 60, 1))).toEqual(2 * 60 * 60);
    });

    it("uses the declared duration when it is longer than the audio of the packets", () => {
        expect(getOggOpusDurationSeconds(createOggOpusBuffer(1, 42))).toEqual(42);
    });

    it.each([
        ["an empty file", new ArrayBuffer(0)],
        ["a file which is not Ogg", new ArrayBuffer(1024)],
        ["a file cut in the middle of a page", createOggOpusBuffer(42).slice(0, -10)],
        [
            "an Ogg file which is not Opus",
            new TextEncoder().encode("OggS".padEnd(28, "\0") + "\x01vorbis".padEnd(40)).buffer,
        ],
    ])("returns undefined for %s", (_name, buf) => {
        expect(getOggOpusDurationSeconds(buf as ArrayBuffer)).toBeUndefined();
    });
});
