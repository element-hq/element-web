/*
 * Copyright 2024 New Vector Ltd.
 * Copyright 2022 The Matrix.org Foundation C.I.C.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type ImageInfo } from "matrix-js-sdk/src/types";

import { bytesEqual, startsWith } from "./media/bytes";
import { type PngChunk, readPngChunks } from "./media/png";

// scraped out of a macOS hidpi (5660ppm) screenshot png
//                                 5669 px (x-axis)      , 5669 px (y-axis)      , per metre
const PHYS_HIDPI = new Uint8Array([0x00, 0x00, 0x16, 0x25, 0x00, 0x00, 0x16, 0x25, 0x01]);

// GIF layout, see https://www.w3.org/Graphics/GIF/spec-gif89a.txt
/** Offset of the Logical Screen Descriptor's packed fields: after the 6-byte header, the width and the height. */
const GIF_SCREEN_DESCRIPTOR_FLAGS_OFFSET = 10;
/** Bytes from the packed fields to the end of the Logical Screen Descriptor: the flags, background colour and aspect ratio. */
const GIF_SCREEN_DESCRIPTOR_TAIL_LENGTH = 3;
const GIF_GLOBAL_COLOR_TABLE_FLAG = 0x80;
const GIF_GLOBAL_COLOR_TABLE_SIZE_MASK = 0x07;
const GIF_EXTENSION_INTRODUCER = 0x21;
const GIF_GRAPHIC_CONTROL_LABEL = 0xf9;
/** Offset of the delay time in a Graphic Control Extension: after the introducer, label, block size and packed fields. */
const GIF_GRAPHIC_CONTROL_DELAY_OFFSET = 4;
/** Bytes needed to read a Graphic Control Extension's 2-byte delay time. */
const GIF_GRAPHIC_CONTROL_MIN_LENGTH = GIF_GRAPHIC_CONTROL_DELAY_OFFSET + 2;

export function mayBeAnimated(mimeType?: string): boolean {
    return ["image/gif", "image/webp", "image/png", "image/apng", "image/avif"].includes(mimeType!);
}

/**
 * Reads the `is_animated` flag of an image's info, as per MSC4230.
 * Prefers the stable field, falling back to the unstable one sent by older clients.
 *
 * @param info - The `info` of an `m.image` message or `m.sticker` event.
 * @returns whether the sender said the image is animated, or undefined if they did not say.
 */
export function getIsAnimated(info?: ImageInfo): boolean | undefined {
    return info?.is_animated ?? info?.["org.matrix.msc4230.is_animated"];
}

/**
 * Finds the first chunk of the given types which comes before the image data of a PNG.
 *
 * @returns the chunk, or undefined if there is none or the blob is not a valid PNG
 */
async function findPngChunkBeforeImageData(blob: Blob, types: string[]): Promise<PngChunk | undefined> {
    try {
        for await (const chunk of readPngChunks(blob)) {
            if (types.includes(chunk.type)) return chunk;
            if (chunk.type === "IDAT") return undefined;
        }
    } catch {
        // Not a PNG, or truncated: treat it as having no such chunk.
    }
    return undefined;
}

/**
 * Check if a Blob is a PNG with the pixel density of a macOS hidpi screenshot, so it should be displayed at
 * half its pixel size.
 * @param blob The Blob to check.
 * @returns True if the image is a hidpi PNG, false if not or if it could not be parsed.
 */
export async function blobIsHiDpiPng(blob: Blob): Promise<boolean> {
    // pHYs must come before the image data, so there is no need to look further.
    const chunk = await findPngChunkBeforeImageData(blob, ["pHYs"]);
    return !!chunk && bytesEqual(await chunk.readData(), PHYS_HIDPI);
}

/**
 * Check if a Blob contains an animated image.
 * @param blob The Blob to check.
 * @returns True if the image is animated, false if not, or undefined if it could not be determined.
 */
export async function blobIsAnimated(blob: Blob): Promise<boolean | undefined> {
    try {
        // Try parse the image using ImageDecoder as this is the most coherent way of asserting whether a piece of media
        // is or is not animated. Limited availability at time of writing, notably Safari lacks support.
        // https://developer.mozilla.org/en-US/docs/Web/API/ImageDecoder
        const data = await blob.arrayBuffer();
        const decoder = new ImageDecoder({ data, type: blob.type });
        // `completed` rejects as well as `tracks.ready` when the file can't be decoded. We only await `tracks.ready`,
        // so without a handler here the browser would report `completed` as an unhandled rejection.
        decoder.completed.catch(() => {});
        await decoder.tracks.ready;
        if ([...decoder.tracks].some((track) => track.animated)) {
            return true;
        }
    } catch (e) {
        console.warn("ImageDecoder not supported or failed to decode image", e);
        // Not supported by this browser, fall through to manual checks
    }

    switch (blob.type) {
        case "image/webp": {
            // Only extended file format WEBP images support animation, so grab the expected data range and verify header.
            // Based on https://developers.google.com/speed/webp/docs/riff_container#extended_file_format
            const header = new Uint8Array(await blob.slice(0, 21).arrayBuffer());
            if (
                header.length === 21 &&
                startsWith(header, "RIFF") &&
                startsWith(header, "WEBP", 8) &&
                startsWith(header, "VP8X", 12)
            ) {
                const flags = header[20];
                // Flags: R R I L E X _A_ R (reversed)
                const animationFlagMask = 1 << 1;
                return (flags & animationFlagMask) != 0;
            }
            return false;
        }

        case "image/gif": {
            // Based on https://gist.github.com/zakirt/faa4a58cec5a7505b10e3686a226f285
            // More info at http://www.matthewflickinger.com/lab/whatsinagif/bits_and_bytes.asp
            const buffer = await blob.arrayBuffer();
            // A file that ends before the screen descriptor's flags is not a GIF we can read.
            if (buffer.byteLength <= GIF_SCREEN_DESCRIPTOR_FLAGS_OFFSET) return undefined;
            const dv = new DataView(buffer, GIF_SCREEN_DESCRIPTOR_FLAGS_OFFSET);

            const globalColorTable = dv.getUint8(0);
            let globalColorTableSize = 0;
            // check first bit, if 0, then we don't have a Global Color Table
            if (globalColorTable & GIF_GLOBAL_COLOR_TABLE_FLAG) {
                // grab the last 3 bits, to calculate the global color table size -> RGB * 2^(N+1)
                // N is the value in the last 3 bits.
                globalColorTableSize = 3 * Math.pow(2, (globalColorTable & GIF_GLOBAL_COLOR_TABLE_SIZE_MASK) + 1);
            }

            // move on to the Graphics Control Extension
            const offset = GIF_SCREEN_DESCRIPTOR_TAIL_LENGTH + globalColorTableSize;
            // A truncated file may end before the extension.
            if (dv.byteLength < offset + GIF_GRAPHIC_CONTROL_MIN_LENGTH) return undefined;

            const extensionIntroducer = dv.getUint8(offset);
            const graphicsControlLabel = dv.getUint8(offset + 1);
            let delayTime = 0;

            // Graphics Control Extension section is where GIF animation data is stored
            if (extensionIntroducer & GIF_EXTENSION_INTRODUCER && graphicsControlLabel & GIF_GRAPHIC_CONTROL_LABEL) {
                delayTime = dv.getUint16(offset + GIF_GRAPHIC_CONTROL_DELAY_OFFSET);
            }

            return !!delayTime;
        }

        case "image/png":
        case "image/apng": {
            // An animated PNG has an acTL chunk before its image data.
            return !!(await findPngChunkBeforeImageData(blob, ["acTL"]));
        }
    }
}
