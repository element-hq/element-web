/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * The ISO base media file format is the container used by MP4, QuickTime, M4A, HEIF, AVIF and JPEG XL. A file
 * is a sequence of boxes, each a big-endian 32-bit size, a four-character type and a payload, which may itself
 * hold more boxes. A size of 1 means a 64-bit size follows the type, and a size of 0 means the box runs to the
 * end of whatever holds it. A box of type `uuid` has a 16-byte extended type after its header.
 */

import { dataView, readAscii, readBytes } from "./bytes";
import { MetadataStripError } from "./MetadataStripError";

/** The location of a box within a buffer. */
export interface Box {
    /** The four-character box type. */
    type: string;
    /** Offset of the box. */
    offset: number;
    /** Length of the size, type, large size and UUID fields which precede the payload. */
    headerSize: number;
    /** Offset just past the box. */
    end: number;
}

/**
 * Reads a big-endian unsigned integer of 0, 4 or 8 bytes, as used for 64-bit box sizes and the
 * variable-width fields of `iloc`. A width of 0 means the field is absent and reads as 0.
 */
export function readUint(view: DataView, offset: number, size: number): number {
    switch (size) {
        case 0:
            return 0;
        case 4:
            return view.getUint32(offset);
        case 8: {
            const value = view.getBigUint64(offset);
            if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new MetadataStripError("Offset too large");
            return Number(value);
        }
        default:
            throw new MetadataStripError(`Unsupported field size ${size}`);
    }
}

/**
 * Parses the header of the box at `offset`.
 *
 * @param bytes - the buffer holding the box
 * @param offset - offset of the box within `bytes`
 * @param limit - offset of the end of the enclosing box, which a box of size 0 extends to
 * @param base - offset of `bytes` within the file, added to the returned offsets
 */
export function parseBox(bytes: Uint8Array, offset: number, limit: number, base = 0): Box {
    const view = dataView(bytes);
    let size = view.getUint32(offset);
    const type = readAscii(bytes, offset + 4, 4);
    let headerSize = 8;
    if (size === 1) {
        // A large box: the real size is a 64-bit field after the type.
        size = readUint(view, offset + 8, 8);
        headerSize = 16;
    } else if (size === 0) {
        // The box runs to the end of its container.
        size = limit - (base + offset);
    }
    // The extended type of a `uuid` box is part of its header.
    if (type === "uuid") headerSize += 16;
    const end = base + offset + size;
    if (size < headerSize || end > limit) throw new MetadataStripError(`Bad size for box ${type} at ${offset}`);
    return { type, offset: base + offset, headerSize, end };
}

/**
 * Lists the boxes held within `[start, end)` of an in-memory buffer.
 */
export function childBoxes(bytes: Uint8Array, start: number, end: number): Box[] {
    const boxes: Box[] = [];
    let offset = start;
    // Fewer than 8 bytes can't hold a box header, so any such remainder is ignored.
    while (offset + 8 <= end) {
        const box = parseBox(bytes, offset, end);
        boxes.push(box);
        offset = box.end;
    }
    return boxes;
}

/**
 * Lists the top-level boxes of a file, reading only their headers so that large media is not loaded.
 */
export async function topLevelBoxes(file: Blob): Promise<Box[]> {
    const boxes: Box[] = [];
    let offset = 0;
    while (offset + 8 <= file.size) {
        // 32 bytes covers the longest header: size, type, 64-bit size and a `uuid` box's extended type.
        const header = await readBytes(file, offset, Math.min(offset + 32, file.size));
        const box = parseBox(header, 0, file.size, offset);
        boxes.push(box);
        offset = box.end;
    }
    return boxes;
}
