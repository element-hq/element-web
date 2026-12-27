/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { EventType, type IContent, MatrixEvent, MsgType } from "matrix-js-sdk/src/matrix";

/**
 * The stable msgtype of a gallery message, from MSC4274.
 */
export const GALLERY_MSGTYPE = "m.gallery";

/**
 * The unstable msgtype of a gallery message, from MSC4274. This is what clients send today,
 * for example Element X through the Matrix Rust SDK.
 */
export const UNSTABLE_GALLERY_MSGTYPE = "dm.filament.gallery";

/** Item types a gallery item can have, each rendered like a message of the same msgtype. */
const KNOWN_ITEM_TYPES: string[] = [MsgType.Image, MsgType.Video, MsgType.Audio, MsgType.File];

/**
 * The most items read from a gallery. MSC4274 expects galleries of up to about 60 items, given the size limit of
 * an event, so this leaves room while keeping a crafted event from making every viewer render and fetch thousands.
 */
const MAX_GALLERY_ITEMS = 100;

/** Item types shown as tiles in a grid rather than as rows. */
const VISUAL_ITEM_TYPES: string[] = [MsgType.Image, MsgType.Video];

/**
 * Whether the msgtype is a gallery msgtype, stable or unstable.
 */
export function isGalleryMsgType(msgtype: unknown): boolean {
    return msgtype === GALLERY_MSGTYPE || msgtype === UNSTABLE_GALLERY_MSGTYPE;
}

/**
 * Whether the event is a gallery message.
 */
export function isGalleryEvent(event: MatrixEvent): boolean {
    return (
        event.getType() === EventType.RoomMessage && !event.isRedacted() && isGalleryMsgType(event.getContent().msgtype)
    );
}

/**
 * Whether gallery message content has a caption: a non-blank `body`.
 */
export function hasGalleryCaption(content: IContent): boolean {
    return typeof content.body === "string" && content.body.trim().length > 0;
}

/**
 * Read the items of gallery message content, as message content for each item: the item content with its
 * `itemtype` turned into a `msgtype`. Items of an unknown type are shown as files if they have media and
 * skipped otherwise. Malformed items are skipped, and only the first {@link MAX_GALLERY_ITEMS} usable items are read.
 *
 * The gallery has a single caption, its own `body`, so an item with a `filename` gets that filename as its
 * `body` too. Otherwise its `body` would be shown as a caption of its own under the item.
 *
 * @param content - Content of a gallery message.
 * @returns The usable items, in order, or null if the content has no list of items at all.
 */
export function getGalleryItems(content: IContent): IContent[] | null {
    const itemtypes = content.itemtypes;
    if (!Array.isArray(itemtypes)) return null;

    const items: IContent[] = [];
    for (const item of itemtypes) {
        if (items.length >= MAX_GALLERY_ITEMS) break;
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const { itemtype, ...rest } = item as IContent;

        let msgtype: string;
        if (typeof itemtype === "string" && KNOWN_ITEM_TYPES.includes(itemtype)) {
            msgtype = itemtype;
        } else if (typeof rest.url === "string" || (rest.file && typeof rest.file === "object")) {
            msgtype = MsgType.File;
        } else {
            continue;
        }
        const itemContent: IContent = { ...rest, msgtype };
        if (typeof itemContent.filename === "string" && itemContent.filename) {
            itemContent.body = itemContent.filename;
        }
        items.push(itemContent);
    }
    return items;
}

/**
 * Whether every item of a gallery is an image or a video, so the gallery can be shown as a grid of tiles.
 *
 * @param items - The items, from {@link getGalleryItems}.
 * @returns `true` if there is at least one item and all of them are images or videos.
 */
export function isVisualGallery(items: IContent[]): boolean {
    return items.length > 0 && items.every((item) => VISUAL_ITEM_TYPES.includes(item.msgtype!));
}

/** Item events already created for each gallery event, so every caller gets the same objects. */
const itemEventCache = new WeakMap<MatrixEvent, { content: IContent; eventId?: string; events: MatrixEvent[] }>();
/** The position of each item event in its gallery. */
const itemIndexes = new WeakMap<MatrixEvent, number>();
/** The gallery event each item event was created from. */
const itemGalleries = new WeakMap<MatrixEvent, MatrixEvent>();

/**
 * Create one event per gallery item, so each item can be shown by the body made for its msgtype.
 *
 * The item events share the ID, room, sender and timestamp of the gallery event, so per-event
 * settings such as media visibility apply to the whole gallery, and their content is the item
 * content. They are created once per gallery content and ID, and reused afterwards.
 *
 * @param event - A gallery event.
 * @returns The item events, in order. Empty if the gallery has no usable items or was redacted.
 */
export function getGalleryItemEvents(event: MatrixEvent): MatrixEvent[] {
    // A redaction empties the content in place, so the cached items would outlive it
    if (event.isRedacted()) return [];
    const content = event.getContent();
    const eventId = event.getId();
    const cached = itemEventCache.get(event);
    // A local echo gets its real ID once sent, while keeping the same content object
    if (cached?.content === content && cached.eventId === eventId) return cached.events;

    const events = (getGalleryItems(content) ?? []).map((itemContent, index) => {
        const itemEvent = new MatrixEvent({
            type: EventType.RoomMessage,
            event_id: eventId,
            room_id: event.getRoomId(),
            sender: event.getSender(),
            origin_server_ts: event.getTs(),
            content: itemContent,
        });
        itemEvent.sender = event.sender;
        itemIndexes.set(itemEvent, index);
        itemGalleries.set(itemEvent, event);
        return itemEvent;
    });
    itemEventCache.set(event, { content, eventId, events });
    return events;
}

/**
 * A key identifying an event, or a single item when the event is a gallery item from
 * {@link getGalleryItemEvents}. Gallery items share the ID of their gallery, so the ID alone cannot
 * tell them apart.
 */
export function getMediaEventKey(event: MatrixEvent): string | undefined {
    const id = event.getId();
    const index = itemIndexes.get(event);
    return index === undefined ? id : `${id}#${index}`;
}

/**
 * The gallery event an item event belongs to.
 *
 * @param event - Any event.
 * @returns The gallery event if the event is an item from {@link getGalleryItemEvents}, otherwise the event itself.
 */
export function getGalleryEventOfItem(event: MatrixEvent): MatrixEvent {
    return itemGalleries.get(event) ?? event;
}

/**
 * Whether the event is one of the item events from {@link getGalleryItemEvents}. Such an event shares the ID of its
 * gallery, so actions on an event ID, such as removing or reporting it, would act on the whole gallery.
 */
export function isGalleryItemEvent(event: MatrixEvent): boolean {
    return itemGalleries.has(event);
}

/**
 * The position of an item event in its gallery.
 *
 * @param event - Any event.
 * @returns The position if the event is an item from {@link getGalleryItemEvents}, otherwise undefined.
 */
export function getGalleryItemIndex(event: MatrixEvent): number | undefined {
    return itemIndexes.get(event);
}
