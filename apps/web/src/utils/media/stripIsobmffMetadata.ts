/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { assembleFile, bytesEqual, dataView, type FilePart, readAscii, readBytes, writeAscii } from "./bytes";
import { buildEmptyTiff } from "./exif";
import { type Box, childBoxes, parseBox, readUint, topLevelBoxes } from "./isobmff";
import { MetadataStripError } from "./MetadataStripError";

/** Bytes to write over part of the file. Patches never change the file's length. */
interface Patch {
    offset: number;
    bytes: Uint8Array<ArrayBuffer>;
}

/** The UUID with which some cameras and Adobe tools store XMP in a top-level `uuid` box. */
const XMP_UUID = "be7acfcb97a942e89c71999491e3afac";

/**
 * Boxes within `moov` and `trak` that only hold descriptive metadata, such as location and device: user data
 * (`udta`) and metadata such as iTunes-style tags (`meta`).
 */
const METADATA_BOXES = new Set(["udta", "meta"]);

/**
 * The movie, track and media headers (`mvhd`, `tkhd`, `mdhd`), which start with a version and flags, then
 * the creation and modification times.
 */
const TIMESTAMPED_BOXES = new Set(["mvhd", "tkhd", "mdhd"]);

/**
 * Writes `value` over `bytes` from `offset`, returning whether anything changed.
 */
function overwrite(bytes: Uint8Array, offset: number, value: Uint8Array): boolean {
    const changed = !bytesEqual(bytes.subarray(offset, offset + value.length), value);
    bytes.set(value, offset);
    return changed;
}

/**
 * Turns a box into a `free` box of the same size with a zeroed payload, which players skip. The size is
 * unchanged so that every offset elsewhere in the file stays valid.
 */
function neutraliseBox(bytes: Uint8Array, box: Box): boolean {
    const offset = box.offset;
    const type = new Uint8Array(4);
    writeAscii(type, 0, "free");
    // Keep the 64-bit size field of a large box.
    const payloadStart = offset + (dataView(bytes).getUint32(offset) === 1 ? 16 : 8);
    const changedType = overwrite(bytes, offset + 4, type);
    const changedPayload = overwrite(bytes, payloadStart, new Uint8Array(box.end - payloadStart));
    return changedType || changedPayload;
}

/**
 * Zeroes the creation and modification times of an `mvhd`, `tkhd` or `mdhd` box.
 */
function zeroTimestamps(bytes: Uint8Array, box: Box): boolean {
    const payload = box.offset + box.headerSize;
    if (payload >= box.end) throw new MetadataStripError(`Empty ${box.type} box`);
    // The two times follow the 1-byte version and 3 bytes of flags. Version 1 uses 64-bit times; version 0
    // uses 32-bit times.
    const length = bytes[payload] === 1 ? 16 : 8;
    if (payload + 4 + length > box.end) throw new MetadataStripError(`Truncated ${box.type} box`);
    return overwrite(bytes, payload + 4, new Uint8Array(length));
}

/**
 * Removes descriptive metadata from a `moov` box in place: user data and metadata boxes (which hold the
 * location, device and software of a phone recording) and the creation times of the movie and its tracks.
 *
 * @returns whether anything changed
 */
function stripMoov(bytes: Uint8Array, moov: Box): boolean {
    let changed = false;
    const visit = (parent: Box): void => {
        for (const box of childBoxes(bytes, parent.offset + parent.headerSize, parent.end)) {
            if (METADATA_BOXES.has(box.type)) {
                changed = neutraliseBox(bytes, box) || changed;
            } else if (TIMESTAMPED_BOXES.has(box.type)) {
                changed = zeroTimestamps(bytes, box) || changed;
            } else if (box.type === "trak" || box.type === "mdia") {
                // Each track (`trak`) has its own header, user data and media (`mdia`) with a media header.
                visit(box);
            }
        }
    };
    visit(moov);
    return changed;
}

/** Reads a null-terminated string from `offset`, stopping at `end` if there is no terminator. */
function readCString(bytes: Uint8Array, offset: number, end: number): { value: string; next: number } {
    let terminator = bytes.indexOf(0, offset);
    if (terminator === -1 || terminator >= end) terminator = end;
    return { value: readAscii(bytes, offset, terminator - offset), next: terminator + 1 };
}

/**
 * Lists the IDs of items in an `iinf` box which hold metadata: Exif, and XMP stored as a `mime` item.
 *
 * HEIF and AVIF files store images, thumbnails and metadata as numbered items. `iinf` holds an `infe` box
 * describing each one, and `iloc` says where each item's data is.
 */
function findMetadataItems(bytes: Uint8Array, iinf: Box): Map<number, "Exif" | "XMP"> {
    const view = dataView(bytes);
    const payload = iinf.offset + iinf.headerSize;
    // After the version and flags comes the entry count: 16 bits in version 0, 32 bits after that.
    const childrenStart = payload + (bytes[payload] === 0 ? 6 : 8);

    const items = new Map<number, "Exif" | "XMP">();
    for (const infe of childBoxes(bytes, childrenStart, iinf.end)) {
        if (infe.type !== "infe") continue;
        let offset = infe.offset + infe.headerSize;
        const version = bytes[offset];
        offset += 4; // version and flags

        let id: number;
        // Versions 0 and 1 have no item type, but are laid out like a `mime` item: a name, then a content type.
        let itemType = "mime";
        if (version >= 2) {
            id = version === 2 ? view.getUint16(offset) : view.getUint32(offset);
            offset += (version === 2 ? 2 : 4) + 2; // ID and protection index
            itemType = readAscii(bytes, offset, 4);
            offset += 4;
        } else {
            id = view.getUint16(offset);
            offset += 4; // ID and protection index
        }

        if (itemType === "Exif") {
            items.set(id, "Exif");
        } else if (itemType === "mime") {
            // XMP is the item whose content type is RDF.
            const name = readCString(bytes, offset, infe.end);
            const contentType = readCString(bytes, name.next, infe.end);
            if (contentType.value === "application/rdf+xml") items.set(id, "XMP");
        }
    }
    return items;
}

/** Where an item's data is stored. */
interface ItemLocation {
    /** 0: offsets within the file. 1: offsets within the `idat` box. 2: offsets within another item. */
    constructionMethod: number;
    /** Non-zero if the data lives in another file. */
    dataReferenceIndex: number;
    extents: { offset: number; length: number }[];
}

/**
 * Parses an `iloc` box, which says where the data of each item is stored.
 */
function readItemLocations(bytes: Uint8Array, iloc: Box): Map<number, ItemLocation> {
    const view = dataView(bytes);
    let offset = iloc.offset + iloc.headerSize;
    const version = bytes[offset];
    offset += 4; // version and flags

    // Each 4-bit field gives the width in bytes (0, 4 or 8) of a field repeated below. Only versions 1 and 2
    // have an extent index; otherwise those 4 bits are reserved.
    const offsetSize = bytes[offset] >> 4;
    const lengthSize = bytes[offset] & 0x0f;
    const baseOffsetSize = bytes[offset + 1] >> 4;
    const indexSize = version === 1 || version === 2 ? bytes[offset + 1] & 0x0f : 0;
    offset += 2;

    const itemCount = version < 2 ? view.getUint16(offset) : view.getUint32(offset);
    offset += version < 2 ? 2 : 4;

    const locations = new Map<number, ItemLocation>();
    for (let i = 0; i < itemCount; i++) {
        const id = version < 2 ? view.getUint16(offset) : view.getUint32(offset);
        offset += version < 2 ? 2 : 4;
        let constructionMethod = 0;
        if (version === 1 || version === 2) {
            // 12 reserved bits, then the construction method.
            constructionMethod = view.getUint16(offset) & 0x0f;
            offset += 2;
        }
        const dataReferenceIndex = view.getUint16(offset);
        offset += 2;
        const baseOffset = readUint(view, offset, baseOffsetSize);
        offset += baseOffsetSize;
        const extentCount = view.getUint16(offset);
        offset += 2;

        // An item's data may be split into several extents, which are joined in order.
        const extents: ItemLocation["extents"] = [];
        for (let e = 0; e < extentCount; e++) {
            offset += indexSize;
            const extentOffset = readUint(view, offset, offsetSize);
            offset += offsetSize;
            const length = readUint(view, offset, lengthSize);
            offset += lengthSize;
            extents.push({ offset: baseOffset + extentOffset, length });
        }
        if (offset > iloc.end) throw new MetadataStripError("Truncated iloc box");
        locations.set(id, { constructionMethod, dataReferenceIndex, extents });
    }
    return locations;
}

/** An XMP packet with no properties, padded with spaces to replace an XMP item. */
const EMPTY_XMP =
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta>';

/**
 * Builds the bytes that replace a metadata item while keeping its length: an empty Exif block (whose first
 * four bytes say where the TIFF header starts) or an empty XMP packet. Anything too short for those is zeroed.
 */
function buildItemReplacement(kind: "Exif" | "XMP", length: number): Uint8Array<ArrayBuffer> {
    const replacement = new Uint8Array(length);
    if (kind === "Exif") {
        const tiff = buildEmptyTiff();
        if (length >= 4 + tiff.length) replacement.set(tiff, 4); // the leading offset of 0 is already in place
    } else if (length >= EMPTY_XMP.length) {
        replacement.fill(0x20);
        writeAscii(replacement, 0, EMPTY_XMP);
    }
    return replacement;
}

/**
 * Overwrites the Exif and XMP items described by a top-level `meta` box, as used by HEIF and AVIF images.
 * Items keep their length so that every offset elsewhere in the file stays valid. Rotation is stored in the
 * `irot` and `imir` properties rather than in Exif, so it is unaffected.
 *
 * @param file - the whole file
 * @param meta - a copy of the `meta` box, modified in place for items stored in its `idat` box
 * @param patches - receives patches for items stored elsewhere in the file
 * @returns whether the `meta` box itself changed
 */
async function stripItems(file: Blob, meta: Uint8Array, patches: Patch[]): Promise<boolean> {
    const metaBox = parseBox(meta, 0, meta.length);
    let childrenStart = metaBox.headerSize;
    // `meta` is normally a full box with a version and flags, but QuickTime omits them.
    if (readAscii(meta, childrenStart + 4, 4) !== "hdlr") childrenStart += 4;

    const children = childBoxes(meta, childrenStart, meta.length);
    const iinf = children.find((box) => box.type === "iinf");
    const iloc = children.find((box) => box.type === "iloc");
    // Small items can be stored inside the `meta` box itself, in `idat`.
    const idat = children.find((box) => box.type === "idat");
    if (!iinf || !iloc) return false;

    const items = findMetadataItems(meta, iinf);
    if (items.size === 0) return false;
    const locations = readItemLocations(meta, iloc);

    let metaChanged = false;
    for (const [id, kind] of items) {
        const location = locations.get(id);
        // Items without a location have no data, and items in other files are not ours to change.
        if (!location || location.dataReferenceIndex !== 0) continue;
        if (location.constructionMethod > 1) throw new MetadataStripError("Unsupported item construction");
        if (location.constructionMethod === 1 && !idat) throw new MetadataStripError("Item data without idat");

        // A length of 0 means the extent runs to the end of its container.
        const containerStart = location.constructionMethod === 1 ? idat!.offset + idat!.headerSize : 0;
        const containerEnd = location.constructionMethod === 1 ? idat!.end : file.size;
        const extents = location.extents.map(({ offset, length }) => {
            const start = containerStart + offset;
            const end = length === 0 ? containerEnd : start + length;
            if (end > containerEnd) throw new MetadataStripError(`Item ${id} extends past its container`);
            return { start, end };
        });

        const replacement = buildItemReplacement(
            kind,
            extents.reduce((total, { start, end }) => total + end - start, 0),
        );
        let written = 0;
        for (const { start, end } of extents) {
            const chunk = replacement.subarray(written, written + end - start);
            written += end - start;
            if (location.constructionMethod === 1) {
                metaChanged = overwrite(meta, start, chunk) || metaChanged;
            } else if (!bytesEqual(await readBytes(file, start, end), chunk)) {
                patches.push({ offset: start, bytes: chunk });
            }
        }
    }
    return metaChanged;
}

/**
 * Reads the extended type of a `uuid` box as a lowercase hex string.
 */
async function readUuid(file: Blob, box: Box): Promise<string> {
    const uuid = await readBytes(file, box.offset + box.headerSize - 16, box.offset + box.headerSize);
    return Array.from(uuid, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Builds the output file by writing each patch over the original.
 */
function applyPatches(file: File, patches: Patch[]): File {
    patches.sort((a, b) => a.offset - b.offset);
    const parts: FilePart[] = [];
    let offset = 0;
    for (const patch of patches) {
        if (patch.offset < offset) throw new MetadataStripError("Overlapping metadata");
        parts.push(file.slice(offset, patch.offset), patch.bytes);
        offset = patch.offset + patch.bytes.length;
    }
    if (offset > file.size) throw new MetadataStripError("Metadata extends past the end of the file");
    parts.push(file.slice(offset));
    return assembleFile(file, parts);
}

/**
 * Removes metadata from a file in the ISO base media format, as used by MP4, QuickTime and M4A audio, and by
 * HEIF and AVIF images. Nothing is moved, so the media itself is untouched and no offsets need rewriting:
 * metadata boxes become `free` boxes, metadata items are overwritten with blank data and timestamps are
 * zeroed.
 *
 * Only the top-level `moov` and `meta` boxes and XMP `uuid` boxes are read into memory, so large videos are
 * not loaded.
 *
 * @param file - the media file
 * @returns the stripped file, or `file` itself if it held no metadata
 */
export async function stripIsobmffMetadata(file: File): Promise<File> {
    const patches: Patch[] = [];

    for (const box of await topLevelBoxes(file)) {
        if (box.type === "moov") {
            const moov = await readBytes(file, box.offset, box.end);
            if (stripMoov(moov, parseBox(moov, 0, moov.length))) patches.push({ offset: box.offset, bytes: moov });
        } else if (box.type === "meta") {
            const meta = await readBytes(file, box.offset, box.end);
            if (await stripItems(file, meta, patches)) patches.push({ offset: box.offset, bytes: meta });
        } else if (box.type === "udta" || (box.type === "uuid" && (await readUuid(file, box)) === XMP_UUID)) {
            // User data which some writers put at the top level rather than in `moov`, and XMP from cameras and
            // Adobe tools.
            const bytes = await readBytes(file, box.offset, box.end);
            if (neutraliseBox(bytes, parseBox(bytes, 0, bytes.length))) patches.push({ offset: box.offset, bytes });
        }
    }

    return patches.length > 0 ? applyPatches(file, patches) : file;
}
