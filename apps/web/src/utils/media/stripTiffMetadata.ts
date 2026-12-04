/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { assembleFile, bytesEqual, dataView, readAll } from "./bytes";
import {
    COLOR_SPACE_TAG,
    EXIF_IFD_TAG,
    EXIF_VERSION_TAG,
    FLASHPIX_VERSION_TAG,
    GPS_IFD_TAG,
    INTEROP_IFD_TAG,
    INTEROP_INDEX_TAG,
    INTEROP_VERSION_TAG,
    ORIENTATION_TAG,
} from "./exif";
import { MetadataStripError } from "./MetadataStripError";

/*
 * A TIFF file starts with an 8-byte header: the byte order ("II" for little-endian, "MM" for big-endian), the
 * number 42 and the offset of the first IFD (image file directory). An IFD is a 2-byte entry count, then
 * 12-byte entries, then the 4-byte offset of the next IFD, or 0. Each entry is a 2-byte tag, a 2-byte type, a
 * 4-byte count of values and 4 bytes holding the values themselves if they fit, or else their offset.
 */

/** Tag of the offsets of IFDs holding reduced-resolution copies of the image, such as thumbnails. */
const SUB_IFDS_TAG = 0x014a;

/**
 * Tags of an image IFD which are needed to decode and display the image. Everything else is dropped,
 * including the description, make, model, software, date, artist, host computer, copyright, XMP, IPTC and
 * Photoshop data (which can hold hidden layers).
 */
const IMAGE_TAGS = new Set([
    0x00fe, // NewSubfileType
    0x00ff, // SubfileType
    0x0100, // ImageWidth
    0x0101, // ImageLength
    0x0102, // BitsPerSample
    0x0103, // Compression
    0x0106, // PhotometricInterpretation
    0x0107, // Threshholding
    0x0108, // CellWidth
    0x0109, // CellLength
    0x010a, // FillOrder
    0x0111, // StripOffsets
    ORIENTATION_TAG,
    0x0115, // SamplesPerPixel
    0x0116, // RowsPerStrip
    0x0117, // StripByteCounts
    0x0118, // MinSampleValue
    0x0119, // MaxSampleValue
    0x011a, // XResolution
    0x011b, // YResolution
    0x011c, // PlanarConfiguration
    0x0122, // GrayResponseUnit
    0x0123, // GrayResponseCurve
    0x0124, // T4Options
    0x0125, // T6Options
    0x0128, // ResolutionUnit
    0x0129, // PageNumber
    0x012d, // TransferFunction
    0x013d, // Predictor
    0x013e, // WhitePoint
    0x013f, // PrimaryChromaticities
    0x0140, // ColorMap
    0x0141, // HalftoneHints
    0x0142, // TileWidth
    0x0143, // TileLength
    0x0144, // TileOffsets
    0x0145, // TileByteCounts
    0x014c, // InkSet
    0x014e, // NumberOfInks
    0x0150, // DotRange
    0x0152, // ExtraSamples
    0x0153, // SampleFormat
    0x0154, // SMinSampleValue
    0x0155, // SMaxSampleValue
    0x0156, // TransferRange
    0x015b, // JPEGTables
    0x0200, // JPEGProc
    0x0201, // JPEGInterchangeFormat
    0x0202, // JPEGInterchangeFormatLength
    0x0203, // JPEGRestartInterval
    0x0205, // JPEGLosslessPredictors
    0x0206, // JPEGPointTransforms
    0x0207, // JPEGQTables
    0x0208, // JPEGDCTables
    0x0209, // JPEGACTables
    0x0211, // YCbCrCoefficients
    0x0212, // YCbCrSubSampling
    0x0213, // YCbCrPositioning
    0x0214, // ReferenceBlackWhite
    0x8773, // ICC profile
]);

/**
 * Tags of an Exif IFD which affect display or which the standard requires. The interoperability IFD is
 * followed separately.
 */
const EXIF_TAGS = new Set([EXIF_VERSION_TAG, FLASHPIX_VERSION_TAG, COLOR_SPACE_TAG]);

/** Tags of an interoperability IFD which say how to interpret the colour space. */
const INTEROP_TAGS = new Set([INTEROP_INDEX_TAG, INTEROP_VERSION_TAG]);

/** The size in bytes of a value of each TIFF field type. */
const TYPE_SIZES: Record<number, number> = {
    1: 1, // BYTE
    2: 1, // ASCII
    3: 2, // SHORT
    4: 4, // LONG
    5: 8, // RATIONAL
    6: 1, // SBYTE
    7: 1, // UNDEFINED
    8: 2, // SSHORT
    9: 4, // SLONG
    10: 8, // SRATIONAL
    11: 4, // FLOAT
    12: 8, // DOUBLE
    13: 4, // IFD
};

/**
 * Removes metadata from the IFDs of a TIFF file in place. Removed entries have their values zeroed, and the
 * remaining entries are moved up so that the IFD's offset, and every offset to image data, stay the same.
 */
class TiffStripper {
    private readonly view: DataView;
    private readonly visited = new Set<number>();

    public constructor(
        private readonly bytes: Uint8Array,
        private readonly littleEndian: boolean,
    ) {
        this.view = dataView(bytes);
    }

    private u16(offset: number): number {
        return this.view.getUint16(offset, this.littleEndian);
    }

    private u32(offset: number): number {
        return this.view.getUint32(offset, this.littleEndian);
    }

    /** The byte range of an entry's value if it is stored outside the entry, otherwise undefined. */
    private outOfLineValue(entry: number): [number, number] | undefined {
        const size = TYPE_SIZES[this.u16(entry + 2)];
        if (size === undefined) throw new MetadataStripError(`Unknown TIFF type at ${entry}`);
        const length = size * this.u32(entry + 4);
        // Values of up to 4 bytes are held in the entry itself.
        if (length <= 4) return undefined;
        const start = this.u32(entry + 8);
        if (start + length > this.bytes.length) throw new MetadataStripError(`TIFF value outside the file at ${entry}`);
        return [start, start + length];
    }

    /** Zeroes an entry's value if it is stored outside the entry. */
    private zeroValue(entry: number): void {
        const range = this.outOfLineValue(entry);
        if (range) this.bytes.fill(0, ...range);
    }

    /** The offsets an entry points to, such as the IFDs of a SubIFDs entry. */
    private pointers(entry: number): number[] {
        const count = this.u32(entry + 4);
        const values = this.outOfLineValue(entry)?.[0] ?? entry + 8;
        return Array.from({ length: count }, (_, i) => this.u32(values + i * 4));
    }

    /** Checks an IFD lies within the file and has not been seen before, returning its entry count. */
    private enterIfd(offset: number): number {
        if (this.visited.has(offset)) throw new MetadataStripError(`TIFF IFD loop at ${offset}`);
        this.visited.add(offset);
        const count = this.u16(offset);
        if (offset + 2 + count * 12 + 4 > this.bytes.length) throw new MetadataStripError(`TIFF IFD outside the file`);
        return count;
    }

    /** Zeroes an IFD and the values it points to. */
    private zeroIfd(offset: number): void {
        const count = this.enterIfd(offset);
        for (let i = 0; i < count; i++) this.zeroValue(offset + 2 + i * 12);
        this.bytes.fill(0, offset, offset + 2 + count * 12 + 4);
    }

    /**
     * Removes the entries of an IFD whose tags are not in `allowed`, following the IFDs it points to.
     *
     * @returns the number of entries kept, and the offset of the next IFD in the chain
     */
    private compactIfd(offset: number, allowed: Set<number>): { kept: number; next: number } {
        const count = this.enterIfd(offset);
        const kept: Uint8Array[] = [];
        for (let i = 0; i < count; i++) {
            const entry = offset + 2 + i * 12;
            const tag = this.u16(entry);
            let keep = allowed.has(tag);
            // Sub-IFDs are only followed from where they belong: Exif from an image IFD, and interoperability
            // from Exif. Each is kept only if something in it survives.
            if (tag === EXIF_IFD_TAG && allowed === IMAGE_TAGS) {
                keep = this.compactSubIfd(this.u32(entry + 8), EXIF_TAGS);
            } else if (tag === INTEROP_IFD_TAG && allowed === EXIF_TAGS) {
                keep = this.compactSubIfd(this.u32(entry + 8), INTEROP_TAGS);
            } else if (tag === SUB_IFDS_TAG && allowed === IMAGE_TAGS) {
                // Reduced-resolution versions of the image, which are stripped like the image itself.
                for (const subIfd of this.pointers(entry)) this.compactChain(subIfd);
                keep = true;
            } else if (tag === GPS_IFD_TAG) {
                // The location is never kept, so the whole GPS IFD is wiped and its entry dropped below.
                this.zeroIfd(this.u32(entry + 8));
            }
            if (keep) {
                kept.push(this.bytes.slice(entry, entry + 12));
            } else {
                this.zeroValue(entry);
            }
        }

        const next = this.u32(offset + 2 + count * 12);
        // Move the kept entries up, then write the next-IFD offset after them and zero what is left over.
        this.view.setUint16(offset, kept.length, this.littleEndian);
        kept.forEach((entry, i) => this.bytes.set(entry, offset + 2 + i * 12));
        const nextOffset = offset + 2 + kept.length * 12;
        this.view.setUint32(nextOffset, next, this.littleEndian);
        this.bytes.fill(0, nextOffset + 4, offset + 2 + count * 12 + 4);
        return { kept: kept.length, next };
    }

    /** Compacts an Exif or interoperability IFD, zeroing it if nothing is left. Returns whether to keep it. */
    private compactSubIfd(offset: number, allowed: Set<number>): boolean {
        const { kept } = this.compactIfd(offset, allowed);
        if (kept > 0) return true;
        // All that is left of an empty IFD is its entry count and next-IFD offset.
        this.bytes.fill(0, offset, offset + 2 + 4);
        return false;
    }

    /** Compacts a chain of image IFDs, such as the pages of a multi-page TIFF. */
    public compactChain(offset: number): void {
        while (offset !== 0) {
            offset = this.compactIfd(offset, IMAGE_TAGS).next;
        }
    }
}

/**
 * Removes metadata from a TIFF image without re-encoding it. Only the tags needed to decode and display each
 * image are kept, along with the Exif colour space. Nothing is moved, so offsets to the image data stay valid.
 * BigTIFF files are not supported.
 *
 * @param file - the TIFF image
 * @returns the stripped file, or `file` itself if it held no metadata
 */
export async function stripTiffMetadata(file: File): Promise<File> {
    const original = await readAll(file);
    if (original.length < 8) throw new MetadataStripError("Not a TIFF");
    // "II" or "MM", then 42; BigTIFF, which has 64-bit offsets, uses 43 instead.
    const byteOrder = dataView(original).getUint16(0);
    if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) throw new MetadataStripError("Not a TIFF");
    const littleEndian = byteOrder === 0x4949;
    const version = dataView(original).getUint16(2, littleEndian);
    if (version === 43) throw new MetadataStripError("BigTIFF is not supported");
    if (version !== 42) throw new MetadataStripError("Not a TIFF");

    const bytes = original.slice();
    // The header ends with the offset of the first image's IFD.
    new TiffStripper(bytes, littleEndian).compactChain(dataView(bytes).getUint32(4, littleEndian));
    return bytesEqual(bytes, original) ? file : assembleFile(file, [bytes]);
}
