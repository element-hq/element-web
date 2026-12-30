/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { assembleFile, readBytes } from "./bytes";
import { topLevelBoxes } from "./isobmff";
import { MetadataStripError } from "./MetadataStripError";

/**
 * Boxes of the JPEG XL container which hold metadata: Exif, XMP (`xml `), JUMBF (`jumb`), Brotli-compressed
 * copies of those (`brob`), and the JPEG reconstruction data (`jbrd`), which refers to the Exif and XMP and
 * is only needed to turn the image back into the original JPEG.
 */
const METADATA_BOXES = new Set(["Exif", "xml ", "jumb", "brob", "jbrd"]);

/**
 * Removes metadata boxes from a JPEG XL file. The orientation is stored in the image codestream, not in
 * Exif, so it is unaffected. A bare codestream cannot hold metadata and is returned unchanged.
 *
 * A JPEG XL file is either a bare codestream or an ISO base media container which wraps the codestream in
 * boxes alongside any metadata boxes.
 *
 * @param file - the JPEG XL image
 * @returns the stripped file, or `file` itself if it held no metadata
 */
export async function stripJxlMetadata(file: File): Promise<File> {
    // A bare codestream starts with the bytes FF 0A.
    const signature = await readBytes(file, 0, 2);
    if (signature[0] === 0xff && signature[1] === 0x0a) return file;

    // A container starts with a `JXL ` signature box.
    const boxes = await topLevelBoxes(file);
    if (boxes[0]?.type !== "JXL ") throw new MetadataStripError("Not a JPEG XL file");

    const kept = boxes.filter((box) => !METADATA_BOXES.has(box.type));
    if (kept.length === boxes.length) return file;
    return assembleFile(
        file,
        kept.map((box) => file.slice(box.offset, box.end)),
    );
}
