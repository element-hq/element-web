/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { decodeBase64, encodeBase64 } from "matrix-js-sdk/src/matrix";

import { assembleFile, readAll, readAscii } from "./bytes";
import { MetadataStripError } from "./MetadataStripError";

const SVG_NS = "http://www.w3.org/2000/svg";
/** The namespace of `xmlns` and `xmlns:*` attributes, which declare the namespaces a document uses. */
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

/**
 * Namespaces whose elements and attributes affect how an SVG is drawn. Everything else is editor or metadata
 * namespaces, such as Inkscape's (which records file paths and window layout), Illustrator's (which can embed
 * the whole source document), RDF, Dublin Core and Creative Commons.
 */
const KEPT_NAMESPACES = new Set<string | null>([
    // Plain attributes such as `fill` and `d` have no namespace.
    null,
    SVG_NS,
    "http://www.w3.org/1999/xlink",
    "http://www.w3.org/XML/1998/namespace",
    "http://www.w3.org/1999/xhtml",
    "http://www.w3.org/1998/Math/MathML",
]);

/** Strips metadata from an embedded file, returning the same file if there was nothing to remove. */
type EmbeddedStripper = (file: File) => Promise<File>;

/**
 * Converts the bytes of an XML file into a string, honouring a byte order mark or the encoding in its XML declaration.
 */
function xmlBytesToString(bytes: Uint8Array): string {
    let encoding = "utf-8";
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        encoding = "utf-16be";
    } else if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        encoding = "utf-16le";
    } else {
        const declaration = /^<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/.exec(
            readAscii(bytes, 0, Math.min(bytes.length, 256)),
        );
        if (declaration) encoding = declaration[1];
    }
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
}

/** Decodes the percent-encoded payload of a data URI into bytes. */
function percentDecode(data: string): Uint8Array<ArrayBuffer> {
    // Characters which were not percent-encoded stand for their UTF-8 bytes.
    const encoded = new TextEncoder().encode(data);
    const bytes: number[] = [];
    for (let i = 0; i < encoded.length; i++) {
        if (encoded[i] === 0x25 && i + 2 < encoded.length) {
            bytes.push(parseInt(String.fromCharCode(encoded[i + 1], encoded[i + 2]), 16));
            i += 2;
        } else {
            bytes.push(encoded[i]);
        }
    }
    return new Uint8Array(bytes);
}

/**
 * Strips metadata from a file embedded in a `data:` URI, such as a photo placed in an SVG.
 *
 * @returns the new URI, or undefined if there was nothing to remove
 */
async function stripDataUri(uri: string, stripEmbedded: EmbeddedStripper): Promise<string | undefined> {
    // data:[MIME type][;parameter=value...][;base64],data
    const match = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(uri.trim());
    if (!match) return undefined;
    const mimeType = match[1].trim().toLowerCase();
    const isBase64 = match[2].toLowerCase().includes(";base64");
    const data = isBase64 ? decodeBase64(match[3]) : percentDecode(match[3]);

    const file = new File([data], "embedded", { type: mimeType });
    const stripped = await stripEmbedded(file);
    if (stripped === file) return undefined;
    return `data:${mimeType};base64,${encodeBase64(new Uint8Array(await stripped.arrayBuffer()))}`;
}

/**
 * Removes metadata from the children of a node, returning whether anything changed.
 */
async function stripNode(node: Node, stripEmbedded: EmbeddedStripper): Promise<boolean> {
    let changed = false;
    for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.COMMENT_NODE) {
            // Editors use comments to record what made the file, and people use them for notes.
            child.remove();
            changed = true;
        } else if (child.nodeType === Node.PROCESSING_INSTRUCTION_NODE) {
            // A stylesheet affects drawing, but other instructions are for the program which wrote the file.
            if ((child as ProcessingInstruction).target !== "xml-stylesheet") {
                child.remove();
                changed = true;
            }
        } else if (child.nodeType === Node.ELEMENT_NODE) {
            const element = child as Element;
            if (
                !KEPT_NAMESPACES.has(element.namespaceURI) ||
                (element.namespaceURI === SVG_NS && element.localName === "metadata")
            ) {
                element.remove();
                changed = true;
                continue;
            }
            for (const attribute of Array.from(element.attributes)) {
                // A namespace declaration is kept only if the namespace it declares is kept.
                const isNamespaceDeclaration = attribute.namespaceURI === XMLNS_NS;
                if (
                    isNamespaceDeclaration
                        ? !KEPT_NAMESPACES.has(attribute.value)
                        : !KEPT_NAMESPACES.has(attribute.namespaceURI)
                ) {
                    element.removeAttributeNode(attribute);
                    changed = true;
                } else if (attribute.localName === "href" && attribute.value.trimStart().startsWith("data:")) {
                    // An embedded image, such as a photo, carries its own metadata.
                    const uri = await stripDataUri(attribute.value, stripEmbedded);
                    if (uri !== undefined) {
                        attribute.value = uri;
                        changed = true;
                    }
                }
            }
            changed = (await stripNode(element, stripEmbedded)) || changed;
        }
    }
    return changed;
}

/** Whether the bytes are gzip-compressed, as in an `.svgz` file. */
function isGzip(bytes: Uint8Array): boolean {
    return bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Passes bytes through a compression or decompression stream. */
async function transform(
    bytes: Uint8Array<ArrayBuffer>,
    stream: GenericTransformStream,
): Promise<Uint8Array<ArrayBuffer>> {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

/**
 * Removes metadata from an SVG image: `<metadata>` elements, comments, processing instructions other than
 * stylesheets, and elements and attributes in namespaces which don't affect drawing, such as those editors
 * use to record file paths and settings. Images embedded as `data:` URIs are stripped too. Titles and
 * descriptions are kept, as they are part of the image's accessible content. Gzip-compressed SVGs are
 * supported.
 *
 * @param file - the SVG image
 * @param stripEmbedded - strips metadata from embedded images
 * @returns the stripped file, or `file` itself if it held no metadata
 */
export async function stripSvgMetadata(file: File, stripEmbedded: EmbeddedStripper): Promise<File> {
    let bytes = await readAll(file);
    const compressed = isGzip(bytes);
    if (compressed) bytes = await transform(bytes, new DecompressionStream("gzip"));

    const doc = new DOMParser().parseFromString(xmlBytesToString(bytes), "image/svg+xml");
    // DOMParser doesn't throw on malformed XML: it returns a document holding a `parsererror` element.
    if (doc.getElementsByTagName("parsererror").length > 0 || doc.documentElement.localName !== "svg") {
        throw new MetadataStripError("Malformed SVG");
    }

    if (!(await stripNode(doc, stripEmbedded))) return file;

    // The output is always UTF-8, whatever the original encoding.
    let output = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
    if (compressed) output = await transform(output, new CompressionStream("gzip"));
    return assembleFile(file, [output]);
}
