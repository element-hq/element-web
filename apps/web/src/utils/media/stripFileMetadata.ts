/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { MetadataStripError } from "./MetadataStripError";
import { stripBmpMetadata } from "./stripBmpMetadata";
import { stripFlacMetadata } from "./stripFlacMetadata";
import { stripGifMetadata } from "./stripGifMetadata";
import { stripIsobmffMetadata } from "./stripIsobmffMetadata";
import { stripJpegMetadata } from "./stripJpegMetadata";
import { stripJxlMetadata } from "./stripJxlMetadata";
import { stripMp3Metadata } from "./stripMp3Metadata";
import { stripPngMetadata } from "./stripPngMetadata";
import { stripSvgMetadata } from "./stripSvgMetadata";
import { stripTiffMetadata } from "./stripTiffMetadata";
import { stripWavMetadata } from "./stripWavMetadata";
import { stripWebpMetadata } from "./stripWebpMetadata";

type StripImplementation = (file: File) => Promise<File>;

/**
 * The stripper for each supported MIME type. Only types which the upload dialog previews (images, video and
 * audio) are listed: other files are sent exactly as they are.
 */
const STRIP_IMPLEMENTATIONS = new Map<string, StripImplementation>([
    ["image/jpeg", stripJpegMetadata],
    ["image/jxl", stripJxlMetadata],
    ["image/png", stripPngMetadata],
    ["image/apng", stripPngMetadata],
    ["image/webp", stripWebpMetadata],
    ["image/gif", stripGifMetadata],
    ["image/tiff", stripTiffMetadata],
    ["image/bmp", stripBmpMetadata],
    ["image/x-bmp", stripBmpMetadata],
    ["image/x-ms-bmp", stripBmpMetadata],
    // Embedded images are stripped with the same rules as uploaded ones.
    ["image/svg+xml", (file) => stripSvgMetadata(file, stripFileMetadata)],
    ["image/heic", stripIsobmffMetadata],
    ["image/heic-sequence", stripIsobmffMetadata],
    ["image/heif", stripIsobmffMetadata],
    ["image/heif-sequence", stripIsobmffMetadata],
    ["image/avif", stripIsobmffMetadata],
    ["video/mp4", stripIsobmffMetadata],
    ["video/quicktime", stripIsobmffMetadata],
    ["video/x-m4v", stripIsobmffMetadata],
    ["video/3gpp", stripIsobmffMetadata],
    ["video/3gpp2", stripIsobmffMetadata],
    ["audio/mp4", stripIsobmffMetadata],
    ["audio/x-m4a", stripIsobmffMetadata],
    ["audio/m4a", stripIsobmffMetadata],
    ["audio/3gpp", stripIsobmffMetadata],
    ["audio/mpeg", stripMp3Metadata],
    ["audio/mp3", stripMp3Metadata],
    ["audio/flac", stripFlacMetadata],
    ["audio/x-flac", stripFlacMetadata],
    ["audio/wav", stripWavMetadata],
    ["audio/wave", stripWavMetadata],
    ["audio/x-wav", stripWavMetadata],
    ["audio/vnd.wave", stripWavMetadata],
]);

/**
 * Whether {@link stripFileMetadata} knows how to remove metadata from a file of this type.
 *
 * @param mimeType - the file's MIME type, as given by `File.type`
 */
export function canStripFileMetadata(mimeType: string): boolean {
    return STRIP_IMPLEMENTATIONS.has(mimeType.toLowerCase());
}

/**
 * Removes metadata which could identify the sender, such as location, device, timestamps and authorship,
 * from an image, video or audio file. The media itself is never re-encoded (an SVG is re-serialised, which
 * doesn't change what it draws), and the orientation, colour and HDR information needed to display it
 * correctly are kept.
 *
 * The format is chosen from `file.type`; files of other types are returned unchanged.
 *
 * @param file - the file to strip
 * @returns a new file with the same name and type, or `file` itself if there was no metadata to remove or
 *     its type is not supported
 * @throws {MetadataStripError} if the file could not be parsed, in which case it may still hold metadata
 */
export async function stripFileMetadata(file: File): Promise<File> {
    const strip = STRIP_IMPLEMENTATIONS.get(file.type.toLowerCase());
    if (!strip) return file;

    try {
        return await strip(file);
    } catch (e) {
        if (e instanceof MetadataStripError) throw e;
        // Reads past the end of a truncated or malformed file surface as RangeErrors from DataView.
        throw new MetadataStripError(`Failed to strip metadata from ${file.type} file`, { cause: e });
    }
}
