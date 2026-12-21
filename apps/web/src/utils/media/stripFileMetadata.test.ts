/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { canStripFileMetadata, stripFileMetadata } from "./stripFileMetadata";
import { MetadataStripError } from "./MetadataStripError";
import { COLOR_SPACE_TAG, INTEROP_INDEX_TAG, ORIENTATION_TAG, readExifDisplayFields } from "./exif";
import { bytesEqual, concatBytes, crc32, dataView, readAscii } from "./bytes";

/*
 * The fixtures were made with ImageMagick, ffmpeg, heif-enc and avifenc, then tagged with exiftool so that each
 * holds a location, device and author, all of whose text values start with "Leaky". For example:
 *
 *   exiftool -GPSLatitude=51.5007 -GPSLatitudeRef=N -Make=LeakyMake -Orientation#=6 \
 *       -XMP:Creator=LeakyAuthor -IPTC:City=LeakyCity -Comment=LeakyComment "-ThumbnailImage<=thumb.jpg" photo.jpg
 *
 * photo-clean.jpg is photo.jpg before it was tagged.
 */
const fixturesDir = fileURLToPath(import.meta.resolve("../../../test/unit-tests/images"));

function fixture(name: string, type: string): File {
    return new File([fs.readFileSync(path.join(fixturesDir, name))], name, { type, lastModified: 1234 });
}

async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
    return new Uint8Array(await blob.arrayBuffer());
}

/** Encodes a string with one byte per character, unlike `File` which would encode it as UTF-8. */
function latin1(text: string): Uint8Array<ArrayBuffer> {
    return new Uint8Array(Buffer.from(text, "latin1"));
}

function containsAscii(bytes: Uint8Array, text: string): boolean {
    return Buffer.from(bytes).includes(text, 0, "latin1");
}

/** Lists the segments of a JPEG up to its first scan as [marker, payload] pairs. */
function jpegSegments(bytes: Uint8Array): [number, Uint8Array][] {
    const segments: [number, Uint8Array][] = [];
    let offset = 2;
    while (bytes[offset + 1] !== 0xda) {
        const length = dataView(bytes).getUint16(offset + 2);
        segments.push([bytes[offset + 1], bytes.subarray(offset + 4, offset + 2 + length)]);
        offset += 2 + length;
    }
    return segments;
}

/** Builds a JPEG segment. */
function jpegSegment(marker: number, payload: string | Uint8Array): Uint8Array<ArrayBuffer> {
    const data = typeof payload === "string" ? Buffer.from(payload, "latin1") : payload;
    const header = new Uint8Array(4);
    dataView(header).setUint16(0, 0xff00 | marker);
    dataView(header).setUint16(2, data.length + 2);
    return concatBytes(header, data);
}

/** Inserts segments straight after the SOI marker of a JPEG. */
function withSegments(jpeg: Uint8Array, ...segments: Uint8Array[]): Uint8Array<ArrayBuffer> {
    return concatBytes(jpeg.subarray(0, 2), ...segments, jpeg.subarray(2));
}

/** Inserts segments straight after the JFIF header of photo-clean.jpg, which is where stripping puts them. */
function afterJfif(jpeg: Uint8Array, ...segments: Uint8Array[]): Uint8Array<ArrayBuffer> {
    return concatBytes(jpeg.subarray(0, 20), ...segments, jpeg.subarray(20));
}

/** Builds a big-endian TIFF structure whose IFD0 holds a single ASCII Make tag. */
function tiffWithMake(make: string): Uint8Array<ArrayBuffer> {
    const value = latin1(make.padEnd(4, "\0").slice(0, 4));
    const tiff = new Uint8Array(8 + 2 + 12 + 4);
    const view = dataView(tiff);
    view.setUint16(0, 0x4d4d);
    view.setUint16(2, 42);
    view.setUint32(4, 8);
    view.setUint16(8, 1);
    view.setUint16(10, 0x010f); // Make
    view.setUint16(12, 2); // ASCII
    view.setUint32(14, 4);
    tiff.set(value, 18);
    return tiff;
}

/** Lists the chunk types of a PNG. */
function pngChunks(bytes: Uint8Array): string[] {
    const chunks: string[] = [];
    for (let offset = 8; offset < bytes.length; offset += 12 + dataView(bytes).getUint32(offset)) {
        chunks.push(readAscii(bytes, offset + 4, 4));
    }
    return chunks;
}

/** Lists the chunk IDs of a RIFF file, checking the RIFF size matches the file. */
function riffChunks(bytes: Uint8Array): string[] {
    expect(dataView(bytes).getUint32(4, true)).toBe(bytes.length - 8);
    const chunks: string[] = [];
    for (let offset = 12; offset < bytes.length;) {
        const size = dataView(bytes).getUint32(offset + 4, true);
        chunks.push(readAscii(bytes, offset, 4));
        offset += 8 + size + (size & 1);
    }
    return chunks;
}

/** Reads the 32-bit creation time of the first box of the given type in an MP4. */
function creationTime(bytes: Uint8Array, boxType: string): number {
    const offset = Buffer.from(bytes).indexOf(boxType, 0, "latin1");
    expect(offset).toBeGreaterThan(0);
    expect(bytes[offset + 4]).toBe(0); // version 0
    return dataView(bytes).getUint32(offset + 8);
}

describe("stripFileMetadata", () => {
    describe("JPEG", () => {
        it("removes Exif, XMP, IPTC and comments but keeps the orientation and colour space", async () => {
            const file = fixture("photo.jpg", "image/jpeg");
            const stripped = await stripFileMetadata(file);
            const bytes = await bytesOf(stripped);

            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(containsAscii(bytes, "SN123456")).toBe(false);

            // The only metadata left is an Exif block holding the display fields, after the JFIF header.
            const segments = jpegSegments(bytes);
            expect(segments.map(([marker]) => marker)).toEqual([0xe0, 0xe1, 0xdb, 0xdb, 0xc0, 0xc4, 0xc4, 0xc4, 0xc4]);
            const fields = readExifDisplayFields(segments[1][1].subarray(6));
            expect(fields.ifd0.get(ORIENTATION_TAG)).toBe(6);
            expect(fields.exif.get(COLOR_SPACE_TAG)).toBe(0xffff);

            // Everything else is exactly as it was before the photo was tagged.
            const exifLength = 2 + dataView(bytes).getUint16(22);
            const withoutExif = concatBytes(bytes.subarray(0, 20), bytes.subarray(20 + exifLength));
            expect(withoutExif).toEqual(await bytesOf(fixture("photo-clean.jpg", "image/jpeg")));
        });

        it("keeps the name, type and modification time", async () => {
            const stripped = await stripFileMetadata(fixture("photo.jpg", "image/jpeg"));
            expect(stripped.name).toBe("photo.jpg");
            expect(stripped.type).toBe("image/jpeg");
            expect(stripped.lastModified).toBe(1234);
        });

        it("returns the same file when there is no metadata", async () => {
            const file = fixture("photo-clean.jpg", "image/jpeg");
            await expect(stripFileMetadata(file)).resolves.toBe(file);
        });

        it("returns the same file when stripping a second time", async () => {
            const once = await stripFileMetadata(fixture("photo.jpg", "image/jpeg"));
            await expect(stripFileMetadata(once)).resolves.toBe(once);
        });

        it("drops an Exif block which holds nothing that affects display", async () => {
            const clean = await bytesOf(fixture("photo-clean.jpg", "image/jpeg"));
            const exif = jpegSegment(0xe1, concatBytes(latin1("Exif\0\0"), tiffWithMake("Lky")));
            const file = new File([afterJfif(clean, exif)], "a.jpg", { type: "image/jpeg" });

            expect(await bytesOf(await stripFileMetadata(file))).toEqual(clean);
        });

        it("keeps the interoperability index which marks Adobe RGB", async () => {
            const stripped = await stripFileMetadata(fixture("photo.jpg", "image/jpeg"));
            const exif = jpegSegments(await bytesOf(stripped)).find(([marker]) => marker === 0xe1)!;
            const fields = readExifDisplayFields(exif[1].subarray(6));

            expect(fields.exif.get(COLOR_SPACE_TAG)).toBe(0xffff);
            expect(fields.interop.get(INTEROP_INDEX_TAG)).toEqual(latin1("R03\0"));
        });

        it("keeps colour profiles and the Adobe colour transform", async () => {
            const clean = await bytesOf(fixture("photo-clean.jpg", "image/jpeg"));
            const icc = jpegSegment(0xe2, "ICC_PROFILE\0\x01\x01fake-profile");
            const adobe = jpegSegment(0xee, "Adobe\0\x64\0\0\0\0\x01");
            const file = new File([afterJfif(clean, icc, adobe)], "a.jpg", { type: "image/jpeg" });

            await expect(stripFileMetadata(file)).resolves.toBe(file);
        });

        it("moves the JFIF header back to the start", async () => {
            const clean = await bytesOf(fixture("photo-clean.jpg", "image/jpeg"));
            const icc = jpegSegment(0xe2, "ICC_PROFILE\0\x01\x01fake-profile");
            const file = new File([withSegments(clean, icc)], "a.jpg", { type: "image/jpeg" });

            expect(await bytesOf(await stripFileMetadata(file))).toEqual(afterJfif(clean, icc));
        });

        it("removes the JFIF thumbnail and JFXX extension", async () => {
            const clean = await bytesOf(fixture("photo-clean.jpg", "image/jpeg"));
            const jfif = clean.subarray(2, 20);
            const thumbnail = new Uint8Array([1, 1, 0xaa, 0xbb, 0xcc]);
            const jfifWithThumbnail = jpegSegment(0xe0, concatBytes(jfif.subarray(4, 16), thumbnail));
            const jfxx = jpegSegment(0xe0, "JFXX\0\x10LeakyThumbnail");
            const file = new File(
                [concatBytes(clean.subarray(0, 2), jfifWithThumbnail, jfxx, clean.subarray(20))],
                "a.jpg",
                {
                    type: "image/jpeg",
                },
            );

            expect(await bytesOf(await stripFileMetadata(file))).toEqual(clean);
        });

        it("removes data after the end of the image which is not in a multi-picture index", async () => {
            const clean = await bytesOf(fixture("photo-clean.jpg", "image/jpeg"));
            const file = new File([clean, latin1("\xff\xd8LeakyGainMap\xff\xd9")], "a.jpg", { type: "image/jpeg" });

            expect(await bytesOf(await stripFileMetadata(file))).toEqual(clean);
        });

        it("rejects a file which is not a JPEG", async () => {
            const file = new File(["not a jpeg"], "a.jpg", { type: "image/jpeg" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });

        it("rejects a segment which runs past the end of the file", async () => {
            const bytes = await bytesOf(fixture("photo.jpg", "image/jpeg"));
            const file = new File([bytes.subarray(0, 100)], "a.jpg", { type: "image/jpeg" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });
    });

    describe("PNG", () => {
        it("removes text, time and Exif chunks but keeps the display fields", async () => {
            const stripped = await stripFileMetadata(fixture("photo.png", "image/png"));
            const bytes = await bytesOf(stripped);

            expect(containsAscii(bytes, "Leaky")).toBe(false);
            const chunks = pngChunks(bytes);
            expect(chunks).not.toEqual(expect.arrayContaining(["tEXt"]));
            expect(chunks).not.toEqual(expect.arrayContaining(["iTXt"]));
            expect(chunks).not.toEqual(expect.arrayContaining(["zTXt"]));
            expect(chunks).not.toEqual(expect.arrayContaining(["tIME"]));
            expect(chunks.slice(0, 2)).toEqual(["IHDR", "eXIf"]);
            expect(chunks.at(-1)).toBe("IEND");

            const exifLength = dataView(bytes).getUint32(33);
            const exifChunk = bytes.subarray(37, 37 + 4 + exifLength);
            expect(dataView(bytes).getUint32(37 + 4 + exifLength)).toBe(crc32(exifChunk));
            expect(readExifDisplayFields(exifChunk.subarray(4)).ifd0.get(ORIENTATION_TAG)).toBe(6);

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });

        it("keeps ancillary chunks that affect rendering", async () => {
            const bytes = await bytesOf(await stripFileMetadata(fixture("photo.png", "image/png")));
            const original = pngChunks(await bytesOf(fixture("photo.png", "image/png")));
            const kept = ["gAMA", "cHRM", "bKGD", "pHYs", "PLTE", "tRNS", "sRGB", "iCCP"].filter((chunk) =>
                original.includes(chunk),
            );
            expect(pngChunks(bytes)).toEqual(expect.arrayContaining(kept));
        });

        it("handles chunks which straddle or are larger than a read", async () => {
            const original = await bytesOf(fixture("photo.png", "image/png"));
            const chunk = (type: string, length: number): Uint8Array<ArrayBuffer> => {
                const bytes = new Uint8Array(12 + length).fill(0xaa);
                dataView(bytes).setUint32(0, length);
                bytes.set(latin1(type), 4);
                return bytes;
            };
            const ihdr = original.subarray(0, 33);
            const idat1 = chunk("IDAT", 65536 - 33 - 4 - 12);
            const idat2 = chunk("IDAT", 200_000);
            const file = new File(
                [ihdr, idat1, chunk("tEXt", 10), idat2, chunk("tIME", 7), chunk("IEND", 0)],
                "a.png",
                { type: "image/png" },
            );

            const bytes = await bytesOf(await stripFileMetadata(file));
            expect(pngChunks(bytes)).toEqual(["IHDR", "IDAT", "IDAT", "IEND"]);
            // Compared with bytesEqual as toEqual is slow on arrays this size.
            expect(bytesEqual(bytes, concatBytes(ihdr, idat1, idat2, chunk("IEND", 0)))).toBe(true);
        });

        it("rejects a chunk which runs past the end of the file", async () => {
            const bytes = await bytesOf(fixture("photo.png", "image/png"));
            const file = new File([bytes.subarray(0, 100)], "a.png", { type: "image/png" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });

        it("rejects a file which is not a PNG", async () => {
            const file = new File(["not a png"], "a.png", { type: "image/png" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });
    });

    describe("WebP", () => {
        it("removes Exif and XMP but keeps the orientation", async () => {
            const stripped = await stripFileMetadata(fixture("photo.webp", "image/webp"));
            const bytes = await bytesOf(stripped);

            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(riffChunks(bytes)).toEqual(["VP8X", "VP8 ", "EXIF"]);
            // The VP8X flags say there is Exif but no XMP.
            expect(bytes[20] & 0x0c).toBe(0x08);
            const exifStart = Buffer.from(bytes).lastIndexOf("EXIF", undefined, "latin1");
            const exifSize = dataView(bytes).getUint32(exifStart + 4, true);
            expect(exifStart + 8 + exifSize).toBe(bytes.length);
            const fields = readExifDisplayFields(bytes.subarray(exifStart + 8));
            expect(fields.ifd0.get(ORIENTATION_TAG)).toBe(6);

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });

        it("returns a simple-format WebP unchanged", async () => {
            const file = fixture("static-logo.webp", "image/webp");
            await expect(stripFileMetadata(file)).resolves.toBe(file);
        });
    });

    describe("GIF", () => {
        it("removes comments and XMP but keeps the animation", async () => {
            const original = await bytesOf(fixture("animated.gif", "image/gif"));
            const stripped = await stripFileMetadata(fixture("animated.gif", "image/gif"));
            const bytes = await bytesOf(stripped);

            expect(containsAscii(original, "XMP DataXMP")).toBe(true);
            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(containsAscii(bytes, "XMP DataXMP")).toBe(false);
            expect(containsAscii(bytes, "NETSCAPE2.0")).toBe(true);
            expect(bytes.at(-1)).toBe(0x3b);

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });

        it("rejects a truncated file", async () => {
            const bytes = await bytesOf(fixture("animated.gif", "image/gif"));
            const file = new File([bytes.subarray(0, 40)], "a.gif", { type: "image/gif" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });
    });

    describe.each([
        ["HEIC", "photo.heic", "image/heic"],
        ["AVIF", "photo.avif", "image/avif"],
    ])("%s", (_, name, type) => {
        it("blanks the Exif and XMP items without moving anything", async () => {
            const original = await bytesOf(fixture(name, type));
            const stripped = await stripFileMetadata(fixture(name, type));
            const bytes = await bytesOf(stripped);

            expect(containsAscii(original, "LeakyMake")).toBe(true);
            expect(bytes.length).toBe(original.length);
            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(containsAscii(bytes, '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF')).toBe(true);

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });
    });

    describe.each([
        ["MP4", "video.mp4", "video/mp4", true],
        ["QuickTime", "video.mov", "video/quicktime", true],
        ["M4A", "audio.m4a", "audio/mp4", false],
    ])("%s", (_, name, type, hasCreationTime) => {
        it("removes user data and timestamps without moving anything", async () => {
            const original = await bytesOf(fixture(name, type));
            const stripped = await stripFileMetadata(fixture(name, type));
            const bytes = await bytesOf(stripped);

            expect(bytes.length).toBe(original.length);
            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(containsAscii(bytes, "+51.5007")).toBe(false);
            if (hasCreationTime) expect(creationTime(original, "mvhd")).not.toBe(0);
            expect(creationTime(bytes, "mvhd")).toBe(0);
            expect(creationTime(bytes, "tkhd")).toBe(0);
            expect(creationTime(bytes, "mdhd")).toBe(0);

            // The media data is untouched.
            const mdat = Buffer.from(original).indexOf("mdat", 0, "latin1");
            const mdatSize = dataView(original).getUint32(mdat - 4);
            expect(bytes.subarray(mdat, mdat + mdatSize - 4)).toEqual(original.subarray(mdat, mdat + mdatSize - 4));

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });
    });

    describe("ISO base media", () => {
        it("blanks a top-level XMP uuid box", async () => {
            const xmpUuid = Buffer.from("be7acfcb97a942e89c71999491e3afac", "hex");
            const payload = Buffer.from("<x:xmpmeta>LeakyXmp</x:xmpmeta>", "latin1");
            const box = new Uint8Array(24 + payload.length);
            dataView(box).setUint32(0, box.length);
            box.set(Buffer.from("uuid", "latin1"), 4);
            box.set(xmpUuid, 8);
            box.set(payload, 24);
            const original = await bytesOf(fixture("video.mp4", "video/mp4"));
            const file = new File([original, box], "a.mp4", { type: "video/mp4" });

            const bytes = await bytesOf(await stripFileMetadata(file));
            expect(bytes.length).toBe(original.length + box.length);
            expect(readAscii(bytes, original.length + 4, 4)).toBe("free");
            expect(containsAscii(bytes, "Leaky")).toBe(false);
        });

        it("rejects a box which runs past the end of the file", async () => {
            const bytes = await bytesOf(fixture("video.mp4", "video/mp4"));
            const file = new File([bytes.subarray(0, bytes.length - 10)], "a.mp4", { type: "video/mp4" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });
    });

    describe("JPEG XL", () => {
        function box(type: string, payload: string): Uint8Array<ArrayBuffer> {
            const bytes = new Uint8Array(8 + payload.length);
            dataView(bytes).setUint32(0, bytes.length);
            bytes.set(Buffer.from(type + payload, "latin1"), 4);
            return bytes;
        }
        const signature = box("JXL ", "\r\n\x87\n");
        const ftyp = box("ftyp", "jxl \0\0\0\0jxl ");
        const codestream = box("jxlc", "\xff\x0afake-codestream");

        it("removes metadata boxes from the container", async () => {
            const file = new File(
                [
                    signature,
                    ftyp,
                    box("Exif", "\0\0\0\0LeakyExif"),
                    box("xml ", "LeakyXmp"),
                    box("brob", "Exif..."),
                    codestream,
                ],
                "a.jxl",
                { type: "image/jxl" },
            );
            const bytes = await bytesOf(await stripFileMetadata(file));
            expect(bytes).toEqual(concatBytes(signature, ftyp, codestream));
        });

        it("returns a bare codestream unchanged", async () => {
            const file = new File([latin1("\xff\x0afake-codestream")], "a.jxl", { type: "image/jxl" });
            await expect(stripFileMetadata(file)).resolves.toBe(file);
        });

        it("returns a container without metadata unchanged", async () => {
            const file = new File([signature, ftyp, codestream], "a.jxl", { type: "image/jxl" });
            await expect(stripFileMetadata(file)).resolves.toBe(file);
        });
    });

    describe("MP3", () => {
        it("removes ID3v2 and ID3v1 tags", async () => {
            const stripped = await stripFileMetadata(fixture("audio.mp3", "audio/mpeg"));
            const bytes = await bytesOf(stripped);

            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(containsAscii(bytes, "ID3")).toBe(false);
            expect(containsAscii(bytes.subarray(-128), "TAG")).toBe(false);
            // The file now starts with an MPEG frame header.
            expect(bytes[0]).toBe(0xff);
            expect(bytes[1] & 0xe0).toBe(0xe0);

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });

        it("removes an APEv2 tag", async () => {
            const audio = await bytesOf(await stripFileMetadata(fixture("audio.mp3", "audio/mpeg")));
            const items = Buffer.from("LeakyApeItems", "latin1");
            const footer = new Uint8Array(32);
            footer.set(Buffer.from("APETAGEX", "latin1"));
            dataView(footer).setUint32(8, 2000, true);
            dataView(footer).setUint32(12, items.length + 32, true);
            const file = new File([audio, items, footer], "a.mp3", { type: "audio/mpeg" });

            expect(await bytesOf(await stripFileMetadata(file))).toEqual(audio);
        });
    });

    describe("FLAC", () => {
        it("removes Vorbis comments and keeps the stream info", async () => {
            const original = await bytesOf(fixture("audio.flac", "audio/flac"));
            const stripped = await stripFileMetadata(fixture("audio.flac", "audio/flac"));
            const bytes = await bytesOf(stripped);

            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(readAscii(bytes, 0, 4)).toBe("fLaC");
            // STREAMINFO is unchanged and still comes first.
            expect(bytes[4] & 0x7f).toBe(0);
            expect(bytes.subarray(5, 42)).toEqual(original.subarray(5, 42));

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });

        it("rejects a file which is not a FLAC file", async () => {
            const file = new File(["not a flac file"], "a.flac", { type: "audio/flac" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });
    });

    describe("WAV", () => {
        it("removes the INFO list", async () => {
            const stripped = await stripFileMetadata(fixture("audio.wav", "audio/wav"));
            const bytes = await bytesOf(stripped);

            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(riffChunks(bytes)).toEqual(["fmt ", "data"]);

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });
    });

    describe.each([
        ["little-endian", "photo.tif"],
        ["big-endian", "photo-be.tif"],
    ])("%s TIFF", (_, name) => {
        /** Lists the tags of the first IFD of a TIFF, and the IFDs it points to, keyed by IFD name. */
        function tiffTags(bytes: Uint8Array): Record<string, number[]> {
            const view = dataView(bytes);
            const littleEndian = bytes[0] === 0x49;
            const tags = (offset: number): number[] =>
                Array.from({ length: view.getUint16(offset, littleEndian) }, (_, i) =>
                    view.getUint16(offset + 2 + i * 12, littleEndian),
                );
            const pointer = (offset: number, tag: number): number | undefined => {
                const index = tags(offset).indexOf(tag);
                return index === -1 ? undefined : view.getUint32(offset + 2 + index * 12 + 8, littleEndian);
            };
            const ifd0 = view.getUint32(4, littleEndian);
            const result: Record<string, number[]> = { ifd0: tags(ifd0) };
            const exif = pointer(ifd0, 0x8769);
            if (exif !== undefined) {
                result.exif = tags(exif);
                const interop = pointer(exif, 0xa005);
                if (interop !== undefined) result.interop = tags(interop);
            }
            return result;
        }

        it("removes metadata tags in place, keeping those needed to display the image", async () => {
            const original = await bytesOf(fixture(name, "image/tiff"));
            const stripped = await stripFileMetadata(fixture(name, "image/tiff"));
            const bytes = await bytesOf(stripped);

            expect(containsAscii(original, "LeakyMake")).toBe(true);
            expect(bytes.length).toBe(original.length);
            expect(containsAscii(bytes, "Leaky")).toBe(false);

            const tags = tiffTags(bytes);
            // No Make, Model, Software, Artist, ImageDescription, DateTime, HostComputer, XMP, IPTC or GPS.
            for (const tag of [0x010f, 0x0110, 0x0131, 0x013b, 0x010e, 0x0132, 0x013c, 0x02bc, 0x83bb, 0x8825]) {
                expect(tags.ifd0).not.toContain(tag);
            }
            expect(tags.ifd0).toEqual(expect.arrayContaining([0x0100, 0x0101, 0x0111, 0x0117]));
            if (name === "photo.tif") {
                expect(tags.ifd0).toContain(ORIENTATION_TAG);
                expect(tags.exif).toEqual([0x9000, COLOR_SPACE_TAG, 0xa005]);
                expect(tags.interop).toEqual([INTEROP_INDEX_TAG, 0x0002]);
            }

            // The image data has not moved.
            const view = dataView(bytes);
            const littleEndian = bytes[0] === 0x49;
            const ifd0 = view.getUint32(4, littleEndian);
            const stripOffsetsIndex = tags.ifd0.indexOf(0x0111);
            const stripOffset = view.getUint32(ifd0 + 2 + stripOffsetsIndex * 12 + 8, littleEndian);
            expect(bytes.subarray(stripOffset)).toEqual(original.subarray(stripOffset));

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });
    });

    describe("TIFF", () => {
        it("rejects BigTIFF", async () => {
            const file = new File([latin1("II+\0\x08\0\0\0\0\0\0\0\0\0\0\0")], "a.tif", { type: "image/tiff" });
            await expect(stripFileMetadata(file)).rejects.toThrow("BigTIFF");
        });

        it("rejects an IFD which runs past the end of the file", async () => {
            const bytes = await bytesOf(fixture("photo.tif", "image/tiff"));
            const file = new File([bytes.subarray(0, 40)], "a.tif", { type: "image/tiff" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });
    });

    describe("BMP", () => {
        /** Builds a 1x1 BMP with a BITMAPV5HEADER and the given colour space and profile. */
        function bmp(colourSpace: string, profile: string, reserved = 0): Uint8Array<ArrayBuffer> {
            const pixelOffset = 14 + 124;
            const profileOffset = 124 + 4;
            const bytes = new Uint8Array(pixelOffset + 4 + profile.length);
            const view = dataView(bytes);
            bytes.set(latin1("BM"));
            view.setUint32(2, bytes.length, true);
            view.setUint16(6, reserved, true);
            view.setUint32(10, pixelOffset, true);
            view.setUint32(14, 124, true);
            view.setInt32(18, 1, true);
            view.setInt32(22, 1, true);
            view.setUint16(26, 1, true);
            view.setUint16(28, 24, true);
            // The colour space is stored as a big-endian four-character code read as a little-endian number.
            bytes.set(latin1(colourSpace).reverse(), 14 + 56);
            view.setUint32(14 + 112, profileOffset, true);
            view.setUint32(14 + 116, profile.length, true);
            bytes.set(latin1("\x00\x00\xff\x00"), pixelOffset);
            bytes.set(latin1(profile), 14 + profileOffset);
            return bytes;
        }

        it("removes the path to a linked colour profile", async () => {
            const original = bmp("LINK", "C:\\Users\\Leaky\\profile.icc\0");
            const stripped = await stripFileMetadata(new File([original], "a.bmp", { type: "image/bmp" }));
            const bytes = await bytesOf(stripped);

            expect(bytes.length).toBe(original.length);
            expect(containsAscii(bytes, "Leaky")).toBe(false);
            expect(readAscii(bytes.slice(14 + 56, 14 + 60).reverse(), 0, 4)).toBe("sRGB");
            expect(dataView(bytes).getUint32(14 + 116, true)).toBe(0);
            // The pixel is untouched.
            expect(bytes.subarray(138, 142)).toEqual(original.subarray(138, 142));
        });

        it("clears the reserved header fields", async () => {
            const stripped = await stripFileMetadata(
                new File([bmp("sRGB", "", 0x1234)], "a.bmp", { type: "image/bmp" }),
            );
            expect(dataView(await bytesOf(stripped)).getUint16(6, true)).toBe(0);
        });

        it("keeps an embedded colour profile", async () => {
            const file = new File([bmp("MBED", "fake-icc-profile")], "a.bmp", { type: "image/bmp" });
            await expect(stripFileMetadata(file)).resolves.toBe(file);
        });

        it("rejects a file which is not a BMP", async () => {
            const file = new File(["not a bmp at all"], "a.bmp", { type: "image/bmp" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });
    });

    it("returns files of other types unchanged", async () => {
        const file = new File(["LeakyText"], "notes.txt", { type: "text/plain" });
        await expect(stripFileMetadata(file)).resolves.toBe(file);
    });

    it("picks the format from the MIME type regardless of case", async () => {
        const stripped = await stripFileMetadata(
            new File([fs.readFileSync(path.join(fixturesDir, "photo.jpg"))], "a.JPG", { type: "IMAGE/JPEG" }),
        );
        expect(containsAscii(await bytesOf(stripped), "Leaky")).toBe(false);
    });

    it("wraps unexpected errors in a MetadataStripError", async () => {
        const file = fixture("photo.jpg", "image/jpeg");
        vi.spyOn(file, "arrayBuffer").mockRejectedValue(new TypeError("The file could not be read"));

        await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
    });

    it("wraps errors from reading past the end of a buffer in a MetadataStripError", async () => {
        // A box which claims a 64-bit size but is too short to hold it, so reading the size overruns the buffer.
        const file = new File([new Uint8Array([0, 0, 0, 1, 0x6d, 0x6f, 0x6f, 0x76, 0, 0, 0, 0])], "a.mp4", {
            type: "video/mp4",
        });
        await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
    });
});

describe("canStripFileMetadata", () => {
    it.each([
        "image/jpeg",
        "image/png",
        "image/apng",
        "image/webp",
        "image/gif",
        "image/heic",
        "image/avif",
        "image/jxl",
        "video/mp4",
        "video/quicktime",
        "audio/mpeg",
        "audio/flac",
        "audio/wav",
        "audio/mp4",
        "image/tiff",
        "image/bmp",
        "image/svg+xml",
        "IMAGE/JPEG",
    ])("supports %s", (type) => {
        expect(canStripFileMetadata(type)).toBe(true);
    });

    it.each(["text/plain", "application/pdf", "video/webm", "audio/ogg", "image/x-icon", "", "constructor"])(
        "does not support %s",
        (type) => {
            expect(canStripFileMetadata(type)).toBe(false);
        },
    );
});
