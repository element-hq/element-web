/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type IContent, type MsgType } from "matrix-js-sdk/src/matrix";
import { type EncryptedFile, type MediaEventInfo } from "matrix-js-sdk/src/types";

import { UNSTABLE_GALLERY_MSGTYPE } from "./galleryEvents";
import { htmlSerializeFromMdIfNeeded } from "../../editor/serialize";
import SettingsStore from "../../settings/SettingsStore";

/**
 * The most items sent in one gallery, the same as the most media Element X lets you pick for one. Fewer fit in one
 * event in an encrypted room, where a gallery is also split by size.
 */
export const MAX_GALLERY_SEND_ITEMS = 60;

/**
 * The most bytes of content sent in one gallery, leaving room for the rest of the event within the 65,536 bytes a
 * homeserver accepts.
 */
const MAX_GALLERY_CONTENT_BYTES = 60_000;

/**
 * The most bytes of content sent in one gallery in an encrypted room. Encrypting the event and encoding it as base64
 * makes it about a third larger.
 */
const MAX_ENCRYPTED_GALLERY_CONTENT_BYTES = 44_000;

/**
 * One item of a gallery to send: the content of an `m.image`, `m.video`, `m.audio` or `m.file` message, with
 * `itemtype` in place of `msgtype`.
 */
export interface GalleryItemContent {
    itemtype: MsgType.Image | MsgType.Video | MsgType.Audio | MsgType.File;
    /** The name of the file, as items have no caption of their own. */
    body: string;
    info: Partial<MediaEventInfo>;
    /** The location of the media if it is encrypted. */
    file?: EncryptedFile;
    /** The location of the media if it is not encrypted. */
    url?: string;
}

/**
 * The caption of a gallery.
 */
export interface GalleryCaption {
    body: string;
    /** The caption as HTML, if it has any formatting. */
    formatted_body?: string;
}

/**
 * Whether a file can be sent as an item of a gallery. Galleries are kept to images and videos, which are shown
 * as tiles of a grid, while other files are still sent as messages of their own.
 *
 * @param file - The file to check.
 */
export function canSendInGallery(file: File): boolean {
    return file.type.startsWith("image/") || file.type.startsWith("video/");
}

/**
 * Turn the caption typed for a gallery into the `body` and `formatted_body` of the gallery, reading it as markdown
 * if the user sends messages as markdown.
 *
 * @param text - The caption as typed.
 * @returns The caption, or undefined if the text is blank.
 */
export function makeGalleryCaption(text: string): GalleryCaption | undefined {
    const body = text.trim();
    if (!body) return undefined;
    const formattedBody = SettingsStore.getValue("MessageComposerInput.useMarkdown")
        ? htmlSerializeFromMdIfNeeded(body)
        : undefined;
    return formattedBody === undefined ? { body } : { body, formatted_body: formattedBody };
}

function addFormattedCaption(content: IContent, caption?: GalleryCaption): void {
    if (caption?.formatted_body === undefined) return;
    content.format = "org.matrix.custom.html";
    content.formatted_body = caption.formatted_body;
}

/**
 * Build the content of a gallery message, in the shape Element X sends it: the unstable msgtype from MSC4274, the
 * caption as `body`, empty if there is none, and the items under `itemtypes`.
 *
 * @param items - The items of the gallery, in order.
 * @param caption - The caption of the gallery, if any.
 */
export function makeGalleryContent(items: GalleryItemContent[], caption?: GalleryCaption): IContent {
    const content: IContent = {
        msgtype: UNSTABLE_GALLERY_MSGTYPE,
        body: caption?.body ?? "",
    };
    addFormattedCaption(content, caption);
    content.itemtypes = items;
    return content;
}

/**
 * Build the content of a plain media message for a gallery item sent on its own, as a gallery of one item is not
 * worth the clients that can't show galleries. A caption is sent as in MSC2530: as the `body`, with the name of the
 * file as `filename`.
 *
 * @param item - The item to send.
 * @param caption - The caption to send with it, if any.
 */
export function makeSingleItemContent(item: GalleryItemContent, caption?: GalleryCaption): IContent {
    const { itemtype, ...rest } = item;
    const content: IContent = { ...rest, msgtype: itemtype };
    if (caption) {
        content.body = caption.body;
        content.filename = item.body;
        addFormattedCaption(content, caption);
    }
    return content;
}

/**
 * The number of bytes the content takes up as JSON.
 *
 * @param content - Event content.
 */
export function contentSize(content: IContent): number {
    return new TextEncoder().encode(JSON.stringify(content)).length;
}

/**
 * The most bytes of content to send in one gallery.
 *
 * @param encrypted - Whether the room is encrypted.
 */
export function maxGalleryContentSize(encrypted: boolean): number {
    return encrypted ? MAX_ENCRYPTED_GALLERY_CONTENT_BYTES : MAX_GALLERY_CONTENT_BYTES;
}

/**
 * Split the items of a gallery into as few galleries of similar sizes as needed, keeping their order, so that each
 * holds at most {@link MAX_GALLERY_SEND_ITEMS} items and passes the given check.
 *
 * Splitting evenly rather than filling each gallery in turn avoids leaving a last gallery of one item.
 *
 * @param items - The items, in order.
 * @param fits - Whether a group of items is small enough to be sent as one gallery.
 * @returns The groups, in order. A group may hold a single item if no split can fit it with others.
 */
export function splitGalleryItems<T>(items: T[], fits: (group: T[]) => boolean): T[][] {
    if (items.length === 0) return [];
    for (let count = Math.ceil(items.length / MAX_GALLERY_SEND_ITEMS); count < items.length; count++) {
        const groups = splitEvenly(items, count);
        if (groups.every(fits)) return groups;
    }
    return items.map((item) => [item]);
}

/** Split the items into the given number of groups, in order, whose lengths differ by one at most. */
function splitEvenly<T>(items: T[], count: number): T[][] {
    const groups: T[][] = [];
    let start = 0;
    for (let i = 0; i < count; i++) {
        // The first groups take one more item each until the remainder is used up
        const length = Math.floor(items.length / count) + (i < items.length % count ? 1 : 0);
        groups.push(items.slice(start, start + length));
        start += length;
    }
    return groups;
}

/**
 * About how many bytes an image or video takes up in a gallery, besides its file name: its size, dimensions,
 * thumbnail and blurhash, as measured for photos taken on a phone.
 */
const ESTIMATED_ITEM_BYTES = 355;

/**
 * About how many bytes an image or video takes up in a gallery in an encrypted room, besides its file name, which
 * includes the keys to decrypt the file and its thumbnail.
 */
const ESTIMATED_ENCRYPTED_ITEM_BYTES = 840;

/**
 * Estimate how many galleries images and videos are sent as, before they are uploaded, by estimating the size of
 * each item.
 *
 * @param fileNames - The names of the files, in order.
 * @param caption - The caption as typed, which the first gallery carries.
 * @param encrypted - Whether the room is encrypted.
 */
export function estimateGalleryCount(fileNames: string[], caption: string, encrypted: boolean): number {
    const itemBytes = encrypted ? ESTIMATED_ENCRYPTED_ITEM_BYTES : ESTIMATED_ITEM_BYTES;
    const textBytes = (text: string): number => new TextEncoder().encode(JSON.stringify(text)).length;
    const maxSize = maxGalleryContentSize(encrypted) - textBytes(caption.trim());
    const fits = (group: string[]): boolean =>
        group.reduce((size, name) => size + itemBytes + textBytes(name), 0) <= maxSize;
    return splitGalleryItems(fileNames, fits).length;
}
