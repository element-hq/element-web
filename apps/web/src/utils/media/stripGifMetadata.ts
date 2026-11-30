/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { assembleFile, type FilePart, readAll, readAscii, startsWith } from "./bytes";
import { MetadataStripError } from "./MetadataStripError";

/** The first byte of each block after the header, saying what kind of block it is. */
const EXTENSION_INTRODUCER = 0x21;
const IMAGE_SEPARATOR = 0x2c;
const TRAILER = 0x3b;

/** Length of the header ("GIF89a") and logical screen descriptor, which come before the first block. */
const SCREEN_DESCRIPTOR_END = 13;
/** Length of an image descriptor, which starts each frame. */
const IMAGE_DESCRIPTOR_LENGTH = 10;

/**
 * Labels of the extensions which are kept, as they affect how the image is drawn: frame timing and
 * transparency, and text drawn on the image. Other extensions, including comments, are dropped.
 */
const GRAPHIC_CONTROL_LABEL = 0xf9;
const PLAIN_TEXT_LABEL = 0x01;
/** Label of an application extension, which is identified by an 11-character name in its first sub-block. */
const APPLICATION_LABEL = 0xff;

/**
 * Application extensions which affect playback or colour: the animation loop count, under either of its names,
 * and an ICC colour profile. Others, such as XMP, are dropped.
 */
const KEPT_APPLICATIONS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0", "ICCRGBG1012"]);

/**
 * Size in bytes of a colour table described by a packed field, or 0 if the table is absent. The top bit says
 * whether there is a table, and when the low three bits are `n` it has 2^(n+1) entries of 3 bytes each.
 */
function colourTableSize(packed: number): number {
    return packed & 0x80 ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
}

/**
 * Returns the offset just past a run of data sub-blocks. Each sub-block is a length byte followed by that
 * many bytes, and the run ends with a sub-block of length 0.
 */
function skipSubBlocks(bytes: Uint8Array, offset: number): number {
    while (offset < bytes.length) {
        const size = bytes[offset];
        offset += 1 + size;
        if (size === 0) return offset;
    }
    throw new MetadataStripError("Unexpected end of file");
}

/**
 * Removes comments and metadata application extensions (such as XMP) from a GIF without re-encoding it.
 * Animation and colour profile extensions are kept.
 *
 * @param file - the GIF
 * @returns the stripped file, or `file` itself if it held no metadata
 */
export async function stripGifMetadata(file: File): Promise<File> {
    const bytes = await readAll(file);
    if (!startsWith(bytes, "GIF87a") && !startsWith(bytes, "GIF89a")) throw new MetadataStripError("Not a GIF");
    if (bytes.length < SCREEN_DESCRIPTOR_END) throw new MetadataStripError("Unexpected end of file");

    // Keep the header, logical screen descriptor and global colour table, whose size is in the descriptor's
    // packed field.
    let offset = SCREEN_DESCRIPTOR_END + colourTableSize(bytes[10]);
    const parts: FilePart[] = [file.slice(0, offset)];
    let changed = false;

    while (offset < bytes.length && bytes[offset] !== TRAILER) {
        const introducer = bytes[offset];

        if (introducer === IMAGE_SEPARATOR) {
            if (offset + IMAGE_DESCRIPTOR_LENGTH > bytes.length) {
                throw new MetadataStripError("Unexpected end of file");
            }
            // Image descriptor, local colour table (sized by the descriptor's last byte, a packed field), then
            // the LZW minimum code size byte and the image data sub-blocks. Frames are always kept.
            const localColourTableSize = colourTableSize(bytes[offset + IMAGE_DESCRIPTOR_LENGTH - 1]);
            const dataStart = offset + IMAGE_DESCRIPTOR_LENGTH + localColourTableSize + 1;
            const end = skipSubBlocks(bytes, dataStart);
            parts.push(file.slice(offset, end));
            offset = end;
            continue;
        }

        if (introducer !== EXTENSION_INTRODUCER) throw new MetadataStripError(`Unknown GIF block at ${offset}`);
        // An extension is the introducer, a label byte saying which extension it is, then data sub-blocks.
        if (offset + 2 > bytes.length) throw new MetadataStripError("Unexpected end of file");
        const label = bytes[offset + 1];
        const end = skipSubBlocks(bytes, offset + 2);

        let keep = label === GRAPHIC_CONTROL_LABEL || label === PLAIN_TEXT_LABEL;
        // The application's name is the whole of the first sub-block, so that sub-block's length byte is 11.
        if (label === APPLICATION_LABEL && bytes[offset + 2] === 11) {
            keep = KEPT_APPLICATIONS.has(readAscii(bytes, offset + 3, 11));
        }

        if (keep) {
            parts.push(file.slice(offset, end));
        } else {
            changed = true;
        }
        offset = end;
    }

    if (offset >= bytes.length) throw new MetadataStripError("Unexpected end of file");
    parts.push(file.slice(offset, offset + 1));
    // Anything after the trailer is not part of the image, so is dropped.
    if (offset + 1 < bytes.length) changed = true;

    return changed ? assembleFile(file, parts) : file;
}
