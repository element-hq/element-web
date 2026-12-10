/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// Opus in Ogg always counts samples at 48kHz, whatever the rate of the original audio
const OPUS_SAMPLE_RATE = 48000;
// Size of an Ogg page header, without its segment table
const PAGE_HEADER_SIZE = 27;
// A segment of this size means that the packet continues in the next segment
const FULL_SEGMENT_SIZE = 255;
// Value of the sample count of a page on which no packet ends
const NO_SAMPLE_COUNT = 0xffffffffffffffffn;
// The first two packets of the file describe the audio and hold no audio
const HEADER_PACKET_COUNT = 2;

/**
 * Reads how many milliseconds of audio an Opus packet holds from its first bytes.
 * @param firstByte The first byte of the packet
 * @param secondByte The second byte of the packet
 */
function getPacketMilliseconds(firstByte: number, secondByte: number): number {
    // The top 5 bits choose the length of a frame, see https://datatracker.ietf.org/doc/html/rfc6716#section-3.1
    const config = firstByte >> 3;
    let frameMilliseconds: number;
    if (config < 12) frameMilliseconds = [10, 20, 40, 60][config & 3];
    else if (config < 16) frameMilliseconds = [10, 20][config & 1];
    else frameMilliseconds = [2.5, 5, 10, 20][config & 3];

    // The low 2 bits say how many frames the packet has: 1, 2, 2 or the count held by the second byte
    const frameCount = [1, 2, 2, secondByte & 0x3f][firstByte & 3];
    return frameMilliseconds * frameCount;
}

/**
 * Reads the duration of an Ogg Opus file, the format of voice messages, from the file itself.
 *
 * The duration written in the file is not trusted alone, as a file can declare less audio than it
 * holds. The audio of every packet is counted too and the longer of the two is returned.
 * @param buf The audio file
 * @returns The duration in seconds, or undefined if the file is not Ogg Opus or cannot be read
 */
export function getOggOpusDurationSeconds(buf: ArrayBuffer): number | undefined {
    const bytes = new Uint8Array(buf);
    const view = new DataView(buf);
    const hasText = (offset: number, text: string): boolean => {
        if (offset + text.length > bytes.length) return false;
        for (let i = 0; i < text.length; i++) {
            if (bytes[offset + i] !== text.charCodeAt(i)) return false;
        }
        return true;
    };

    // The first page only holds the Opus header, which starts after the page header and its one segment size
    if (!hasText(PAGE_HEADER_SIZE + 1, "OpusHead")) return undefined;

    let declaredSamples = 0n;
    let packetMilliseconds = 0;
    let packetCount = 0;
    let isPacketContinued = false;

    // A file is a list of pages. Each page has a header, the sizes of its segments, then the segments.
    // A packet is made of the segments up to the first one which is not full.
    let offset = 0;
    while (offset < bytes.length) {
        if (!hasText(offset, "OggS") || offset + PAGE_HEADER_SIZE > bytes.length) return undefined;

        // Each page says how many samples the file has played by its end
        const samples = view.getBigUint64(offset + 6, true);
        if (samples !== NO_SAMPLE_COUNT && samples > declaredSamples) declaredSamples = samples;

        const segmentCount = bytes[offset + 26];
        const sizesOffset = offset + PAGE_HEADER_SIZE;
        let segmentOffset = sizesOffset + segmentCount;
        if (segmentOffset > bytes.length) return undefined;

        for (let i = 0; i < segmentCount; i++) {
            const size = bytes[sizesOffset + i];
            if (segmentOffset + size > bytes.length) return undefined;

            if (!isPacketContinued) {
                if (packetCount >= HEADER_PACKET_COUNT && size > 0) {
                    const firstByte = bytes[segmentOffset];
                    // The frame count is in the second byte, which the segment must hold
                    if ((firstByte & 3) === 3 && size < 2) return undefined;
                    packetMilliseconds += getPacketMilliseconds(firstByte, bytes[segmentOffset + 1]);
                }
                packetCount++;
            }

            isPacketContinued = size === FULL_SEGMENT_SIZE;
            segmentOffset += size;
        }

        offset = segmentOffset;
    }

    // shortcut: the few milliseconds of pre-skip are not subtracted, do it if an exact duration is needed
    return Math.max(packetMilliseconds / 1000, Number(declaredSamples) / OPUS_SAMPLE_RATE);
}

/**
 * Reads the number of channels of an Ogg Opus file. Only to be called on a file whose duration
 * could be read by {@link getOggOpusDurationSeconds}.
 * @param buf The audio file
 * @returns The number of channels, or undefined if the file does not hold one
 */
export function getOggOpusChannelCount(buf: ArrayBuffer): number | undefined {
    // The Opus header is the text "OpusHead", one byte of version, then the channel count.
    // A file cut before it has none, and a file cannot have 0 channel.
    return new Uint8Array(buf)[PAGE_HEADER_SIZE + 1 + 9] || undefined;
}
