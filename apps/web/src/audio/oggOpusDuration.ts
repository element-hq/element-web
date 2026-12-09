/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// Opus in Ogg always counts samples at 48kHz, whatever the rate of the original audio
const OPUS_SAMPLE_RATE = 48000;
// Size of an Ogg page header, without its segment table
const PAGE_HEADER_SIZE = 27;

/**
 * Reads the duration of an Ogg Opus file, the format of voice messages, from the file itself.
 * @param buf The audio file
 * @returns The duration in seconds, or undefined if the file is not Ogg Opus
 */
export function getOggOpusDurationSeconds(buf: ArrayBuffer): number | undefined {
    const bytes = new Uint8Array(buf);
    const hasText = (offset: number, text: string): boolean =>
        offset + text.length <= bytes.length && [...text].every((c, i) => bytes[offset + i] === c.charCodeAt(0));

    // The first page only holds the Opus header, which starts after the page header and its one segment size
    if (!hasText(0, "OggS") || !hasText(PAGE_HEADER_SIZE + 1, "OpusHead")) return undefined;

    // Each page says how many samples the file has played by its end, so the last page gives the duration.
    // shortcut: the few milliseconds of pre-skip are not subtracted, do it if an exact duration is needed
    for (let offset = bytes.length - PAGE_HEADER_SIZE; offset >= 0; offset--) {
        if (hasText(offset, "OggS")) {
            return Number(new DataView(buf).getBigUint64(offset + 6, true)) / OPUS_SAMPLE_RATE;
        }
    }
}
