/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import { MatrixEvent } from "matrix-js-sdk/src/matrix";

import {
    getGalleryEventOfItem,
    getGalleryItemEvents,
    getGalleryItemIndex,
    getGalleryItems,
    getMediaEventKey,
    hasGalleryCaption,
    isGalleryEvent,
    isGalleryItemEvent,
    isGalleryMsgType,
    isVisualGallery,
} from "./galleryEvents";

const image = { itemtype: "m.image", body: "a.png", url: "mxc://server/a", info: { mimetype: "image/png" } };
const video = { itemtype: "m.video", body: "b.mp4", url: "mxc://server/b", info: { mimetype: "video/mp4" } };

function mkGallery(content: Record<string, unknown>): MatrixEvent {
    return new MatrixEvent({
        type: "m.room.message",
        event_id: "$gallery",
        room_id: "!room:server",
        sender: "@alice:server",
        origin_server_ts: 1234,
        content: { msgtype: "dm.filament.gallery", body: "", ...content },
    });
}

describe("galleryEvents", () => {
    it("recognises the stable and unstable msgtypes", () => {
        expect(isGalleryMsgType("m.gallery")).toBe(true);
        expect(isGalleryMsgType("dm.filament.gallery")).toBe(true);
        expect(isGalleryMsgType("m.image")).toBe(false);
        expect(isGalleryMsgType(undefined)).toBe(false);
    });

    it("recognises gallery events", () => {
        expect(isGalleryEvent(mkGallery({ itemtypes: [image] }))).toBe(true);
        expect(isGalleryEvent(mkGallery({ msgtype: "m.gallery", itemtypes: [image] }))).toBe(true);
        expect(isGalleryEvent(mkGallery({ msgtype: "m.text" }))).toBe(false);
    });

    describe("getGalleryItems", () => {
        it("turns each itemtype into a msgtype", () => {
            expect(getGalleryItems({ itemtypes: [image, video] })).toEqual([
                { msgtype: "m.image", body: "a.png", url: "mxc://server/a", info: { mimetype: "image/png" } },
                { msgtype: "m.video", body: "b.mp4", url: "mxc://server/b", info: { mimetype: "video/mp4" } },
            ]);
        });

        it("returns null when there is no list of items", () => {
            expect(getGalleryItems({})).toBeNull();
            expect(getGalleryItems({ itemtypes: "m.image" })).toBeNull();
            expect(getGalleryItems({ itemtypes: { 0: image } })).toBeNull();
        });

        it("shows unknown item types with media as files and skips the others", () => {
            const encryptedFile = { url: "mxc://server/c", key: {}, iv: "", hashes: {}, v: "v2" };
            expect(
                getGalleryItems({
                    itemtypes: [
                        { itemtype: "org.example.model", body: "a.glb", url: "mxc://server/a" },
                        { itemtype: "org.example.model", body: "c.glb", file: encryptedFile },
                        { itemtype: "org.example.text", body: "hello" },
                        { body: "no type" },
                    ],
                }),
            ).toEqual([
                { msgtype: "m.file", body: "a.glb", url: "mxc://server/a" },
                { msgtype: "m.file", body: "c.glb", file: encryptedFile },
            ]);
        });

        it("uses the filename of an item as its body, so it has no caption of its own", () => {
            expect(getGalleryItems({ itemtypes: [{ ...image, body: "A caption", filename: "a.png" }] })).toEqual([
                expect.objectContaining({ body: "a.png", filename: "a.png" }),
            ]);
        });

        it("reads at most the first hundred items", () => {
            const items = getGalleryItems({ itemtypes: Array.from({ length: 1500 }, () => image) });
            expect(items).toHaveLength(100);
        });

        it("skips malformed items", () => {
            expect(getGalleryItems({ itemtypes: [null, 3, "m.image", [image], image] })).toHaveLength(1);
        });
    });

    describe("getGalleryItemEvents", () => {
        it("creates an event per item sharing the gallery's ID, room, sender and timestamp", () => {
            const gallery = mkGallery({ itemtypes: [image, video] });
            const items = getGalleryItemEvents(gallery);

            expect(items).toHaveLength(2);
            for (const item of items) {
                expect(item.getId()).toBe("$gallery");
                expect(item.getRoomId()).toBe("!room:server");
                expect(item.getSender()).toBe("@alice:server");
                expect(item.getTs()).toBe(1234);
            }
            expect(items[0].getContent()).toEqual(expect.objectContaining({ msgtype: "m.image", body: "a.png" }));
            expect(items[1].getContent()).toEqual(expect.objectContaining({ msgtype: "m.video", body: "b.mp4" }));
        });

        it("reuses the item events for the same content", () => {
            const gallery = mkGallery({ itemtypes: [image] });
            expect(getGalleryItemEvents(gallery)[0]).toBe(getGalleryItemEvents(gallery)[0]);
        });

        it("takes the real ID of a local echo once it is sent", () => {
            const gallery = mkGallery({ itemtypes: [image] });
            gallery.event.event_id = "~!room:server:txn1";
            expect(getGalleryItemEvents(gallery)[0].getId()).toBe("~!room:server:txn1");

            // Sending swaps in the real ID, and leaves the content object as it was
            gallery.replaceLocalEventId("$sent");
            const [item] = getGalleryItemEvents(gallery);
            expect(item.getId()).toBe("$sent");
            expect(getGalleryItemEvents(gallery)[0]).toBe(item);
        });

        it("returns no items once the gallery is redacted", () => {
            const gallery = mkGallery({ itemtypes: [image] });
            expect(getGalleryItemEvents(gallery)).toHaveLength(1);

            // A redaction empties the content object in place
            vi.spyOn(gallery, "isRedacted").mockReturnValue(true);
            for (const key of Object.keys(gallery.getContent())) delete gallery.getContent()[key];
            expect(getGalleryItemEvents(gallery)).toEqual([]);
        });

        it("returns no items for malformed content", () => {
            expect(getGalleryItemEvents(mkGallery({}))).toEqual([]);
        });

        it("gives each item its own key", () => {
            const gallery = mkGallery({ itemtypes: [image, image] });
            const items = getGalleryItemEvents(gallery);

            expect(getMediaEventKey(gallery)).toBe("$gallery");
            expect(getMediaEventKey(items[0])).toBe("$gallery#0");
            expect(getMediaEventKey(items[1])).toBe("$gallery#1");
        });
    });

    it("knows whether gallery content has a caption", () => {
        expect(hasGalleryCaption({ body: "Holiday" })).toBe(true);
        expect(hasGalleryCaption({ body: " \n" })).toBe(false);
        expect(hasGalleryCaption({})).toBe(false);
        expect(hasGalleryCaption({ body: 3 })).toBe(false);
    });

    it("knows whether a gallery only holds images and videos", () => {
        expect(isVisualGallery(getGalleryItems({ itemtypes: [image, video] })!)).toBe(true);
        expect(isVisualGallery(getGalleryItems({ itemtypes: [image, { ...image, itemtype: "m.file" }] })!)).toBe(false);
        expect(isVisualGallery([])).toBe(false);
    });

    it("finds the gallery of an item event", () => {
        const gallery = mkGallery({ itemtypes: [image] });
        const [item] = getGalleryItemEvents(gallery);

        expect(getGalleryEventOfItem(item)).toBe(gallery);
        expect(getGalleryEventOfItem(gallery)).toBe(gallery);
    });

    it("tells item events apart from other events", () => {
        const gallery = mkGallery({ itemtypes: [image, video] });
        const [first, second] = getGalleryItemEvents(gallery);

        expect(isGalleryItemEvent(first)).toBe(true);
        expect(isGalleryItemEvent(gallery)).toBe(false);
        expect(getGalleryItemIndex(second)).toBe(1);
        expect(getGalleryItemIndex(gallery)).toBeUndefined();
    });
});
