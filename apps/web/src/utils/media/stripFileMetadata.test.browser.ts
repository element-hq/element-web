/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * Tests which need a real browser: SVG and Ultra HDR XMP are handled with DOMParser, whose namespace support
 * happy-dom does not implement faithfully, and decoding the stripped images checks that a browser still
 * displays them as it did the originals. Everything else is covered by stripFileMetadata.test.ts.
 */

import { describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
// Imported directly, as the SDK's main entry point needs Node's `events`, which isn't available here.
// eslint-disable-next-line no-restricted-imports
import { decodeBase64 } from "matrix-js-sdk/src/base64";

import { stripFileMetadata } from "./stripFileMetadata";
import { MetadataStripError } from "./MetadataStripError";
import { dataView } from "./bytes";

// Paths given to readFile are relative to the project root.
const fixturesDir = "test/unit-tests/images";

async function fixture(name: string, type: string): Promise<File> {
    const base64 = await commands.readFile(`${fixturesDir}/${name}`, "base64");
    return new File([decodeBase64(base64)], name, { type });
}

async function textOf(blob: Blob): Promise<string> {
    return new TextDecoder("latin1").decode(await blob.arrayBuffer());
}

/** Decodes an image the way an `<img>` would, returning its displayed size. */
async function displayedSize(blob: Blob): Promise<[number, number]> {
    const url = URL.createObjectURL(blob);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
    } finally {
        URL.revokeObjectURL(url);
    }
}

/**
 * Finds the entries of a big-endian JPEG multi-picture index.
 *
 * @returns the offset of the TIFF header the entries are relative to, the offset of the entries and their count
 */
function findMpEntries(bytes: Uint8Array): { base: number; values: number; count: number } {
    const mpf = new TextDecoder("latin1").decode(bytes).indexOf("MPF\0");
    expect(mpf).toBeGreaterThan(0);
    const base = mpf + 4;
    const view = dataView(bytes);
    const ifd = base + view.getUint32(base + 4);
    for (let i = 0; i < view.getUint16(ifd); i++) {
        const entry = ifd + 2 + i * 12;
        if (view.getUint16(entry) === 0xb002) {
            return { base, values: base + view.getUint32(entry + 8), count: view.getUint32(entry + 4) / 16 };
        }
    }
    throw new Error("No MP entries");
}

/** Lists the images in a JPEG's multi-picture index as [offset from the start of the file, size]. */
function multiPictureImages(bytes: Uint8Array): [number, number][] {
    const { base, values, count } = findMpEntries(bytes);
    const view = dataView(bytes);
    return Array.from({ length: count }, (_, n) => {
        const size = view.getUint32(values + n * 16 + 4);
        const offset = view.getUint32(values + n * 16 + 8);
        return [n === 0 ? 0 : base + offset, size];
    });
}

describe("stripFileMetadata in a browser", () => {
    it.each([
        ["photo.jpg", "image/jpeg"],
        ["ultrahdr.jpg", "image/jpeg"],
        ["photo.png", "image/png"],
        ["photo.webp", "image/webp"],
        ["animated.gif", "image/gif"],
        ["photo.avif", "image/avif"],
        ["drawing.svg", "image/svg+xml"],
    ])("still displays %s as before", async (name, type) => {
        const file = await fixture(name, type);
        const stripped = await stripFileMetadata(file);

        expect(stripped).not.toBe(file);
        expect(await displayedSize(stripped)).toEqual(await displayedSize(file));
    });

    describe("Ultra HDR JPEG", () => {
        it("keeps the gain map and the properties needed to apply it", async () => {
            const stripped = await stripFileMetadata(await fixture("ultrahdr.jpg", "image/jpeg"));
            const bytes = new Uint8Array(await stripped.arrayBuffer());
            const text = await textOf(stripped);

            expect(text).not.toContain("Leaky");

            // The index lists the primary image and the gain map, which directly follows it.
            const [[, primarySize], [gainMapOffset, gainMapSize]] = multiPictureImages(bytes);
            expect(gainMapOffset).toBe(primarySize);
            expect(gainMapOffset + gainMapSize).toBe(bytes.length);
            const gainMap = new Blob([bytes.subarray(gainMapOffset)], { type: "image/jpeg" });
            expect(await displayedSize(gainMap)).toEqual([12, 6]);

            // The primary image's XMP keeps the gain map version and a directory with the gain map's new length.
            const primary = text.slice(0, primarySize);
            expect(primary).toContain('hdrgm:Version="1.0"');
            expect(primary).toContain(`Item:Semantic="GainMap"`);
            expect(primary).toContain(`Item:Length="${gainMapSize}"`);
            expect(primary).toContain("urn:iso:std:iso:ts:21496:-1");

            // The gain map keeps its tone mapping properties, including those written as elements.
            const gainMapText = text.slice(gainMapOffset);
            expect(gainMapText).toContain('hdrgm:GainMapMax="2.3"');
            expect(gainMapText).toMatch(/<hdrgm:GainMapMin[^>]*>.*<rdf:li>0<\/rdf:li>/s);
            expect(gainMapText).toContain("urn:iso:std:iso:ts:21496:-1");

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });

        it("drops the gain map, and its XMP, if the index can't be followed", async () => {
            const original = new Uint8Array(await (await fixture("ultrahdr.jpg", "image/jpeg")).arrayBuffer());
            // Point the gain map's entry past the end of the file.
            const [, [gainMapOffset]] = multiPictureImages(original);
            const corrupted = original.slice();
            const { values } = findMpEntries(corrupted);
            dataView(corrupted).setUint32(values + 16 + 8, 0xffffff);

            const stripped = await stripFileMetadata(new File([corrupted], "a.jpg", { type: "image/jpeg" }));
            const text = await textOf(stripped);

            expect(stripped.size).toBeLessThan(gainMapOffset);
            expect(text).not.toContain("MPF\0");
            expect(text).not.toContain("hdrgm");
            expect(await displayedSize(stripped)).toEqual([24, 12]);
        });
    });

    describe("SVG", () => {
        it("removes metadata, comments and editor data but keeps what is drawn", async () => {
            const stripped = await stripFileMetadata(await fixture("drawing.svg", "image/svg+xml"));
            const text = await stripped.text();

            expect(text).not.toContain("Leaky");
            expect(text).not.toContain("inkscape");
            expect(text).not.toContain("sodipodi");
            expect(text).not.toContain("<metadata");
            expect(text).not.toContain("<!--");
            expect(text).not.toContain("purl.org");
            expect(text).toContain("<title");
            expect(text).toContain("<desc");
            expect(text).toContain("<?xml-stylesheet");
            expect(text).toContain('fill="#ff0000"');

            // The embedded photo has had its metadata removed too.
            const embedded = /href="data:image\/jpeg;base64,([^"]+)"/.exec(text)![1];
            const photo = decodeBase64(embedded);
            expect(new TextDecoder("latin1").decode(photo)).not.toContain("Leaky");
            expect(await displayedSize(new Blob([photo], { type: "image/jpeg" }))).toEqual([12, 24]);

            await expect(stripFileMetadata(stripped)).resolves.toBe(stripped);
        });

        it("returns an SVG without metadata unchanged", async () => {
            const file = new File(
                ['<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'],
                "a.svg",
                {
                    type: "image/svg+xml",
                },
            );
            await expect(stripFileMetadata(file)).resolves.toBe(file);
        });

        it("strips a gzip-compressed SVG", async () => {
            const svg = await (await fixture("drawing.svg", "image/svg+xml")).arrayBuffer();
            const compressed = await new Response(
                new Blob([svg]).stream().pipeThrough(new CompressionStream("gzip")),
            ).blob();
            const stripped = await stripFileMetadata(new File([compressed], "a.svgz", { type: "image/svg+xml" }));

            const bytes = new Uint8Array(await stripped.arrayBuffer());
            expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]);
            const text = await new Response(
                new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
            ).text();
            expect(text).toContain("<svg");
            expect(text).not.toContain("Leaky");
        });

        it("honours the encoding in the XML declaration", async () => {
            const svg =
                '<?xml version="1.0" encoding="ISO-8859-1"?><!-- Leaky -->' +
                '<svg xmlns="http://www.w3.org/2000/svg"><title>Caf\xe9</title></svg>';
            const file = new File([Uint8Array.from(svg, (c) => c.charCodeAt(0))], "a.svg", { type: "image/svg+xml" });

            const text = await (await stripFileMetadata(file)).text();
            expect(text).toContain("<title>Café</title>");
            expect(text).not.toContain("Leaky");
        });

        it("rejects a file which is not an SVG", async () => {
            const file = new File(["<html><body>not an svg"], "a.svg", { type: "image/svg+xml" });
            await expect(stripFileMetadata(file)).rejects.toBeInstanceOf(MetadataStripError);
        });
    });
});
