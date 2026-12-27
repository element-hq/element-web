/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { MsgType } from "matrix-js-sdk/src/matrix";

import {
    canSendInGallery,
    contentSize,
    galleryCountFor,
    type GalleryItemContent,
    makeGalleryCaption,
    makeGalleryContent,
    makeSingleItemContent,
    MAX_GALLERY_SEND_ITEMS,
    maxGalleryContentSize,
    splitGalleryItems,
} from "./galleryContent";
import { getGalleryItems } from "./galleryEvents";
import SettingsStore from "../../settings/SettingsStore";

const image: GalleryItemContent = {
    itemtype: MsgType.Image,
    body: "first.png",
    info: { mimetype: "image/png", size: 100, w: 10, h: 20 },
    url: "mxc://server/first",
};

const video: GalleryItemContent = {
    itemtype: MsgType.Video,
    body: "second.mp4",
    info: { mimetype: "video/mp4", size: 200 },
    url: "mxc://server/second",
};

describe("canSendInGallery", () => {
    it.each([
        ["image/png", true],
        ["image/jpeg", true],
        ["video/mp4", true],
        ["audio/mpeg", false],
        ["application/pdf", false],
        ["", false],
    ])("for a file of type %j is %s", (type, expected) => {
        expect(canSendInGallery(new File([], "file", { type }))).toBe(expected);
    });
});

describe("makeGalleryCaption", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("is undefined for a blank caption", () => {
        expect(makeGalleryCaption("")).toBeUndefined();
        expect(makeGalleryCaption("  \n ")).toBeUndefined();
    });

    it("keeps plain text as the body only", () => {
        expect(makeGalleryCaption(" A day out ")).toEqual({ body: "A day out" });
    });

    it("adds HTML for markdown", () => {
        expect(makeGalleryCaption("A **great** day")).toEqual({
            body: "A **great** day",
            formatted_body: "A <strong>great</strong> day",
        });
    });

    it("reads markdown as plain text when the user turned markdown off", () => {
        const getValue = SettingsStore.getValue.bind(SettingsStore);
        vi.spyOn(SettingsStore, "getValue").mockImplementation((name: string, ...rest: any[]) =>
            name === "MessageComposerInput.useMarkdown" ? false : getValue(name as any, ...rest),
        );
        expect(makeGalleryCaption("A **great** day")).toEqual({ body: "A **great** day" });
    });
});

describe("makeGalleryContent", () => {
    it("builds a gallery without a caption like Element X, with an empty body", () => {
        expect(makeGalleryContent([image, video])).toEqual({
            msgtype: "dm.filament.gallery",
            body: "",
            itemtypes: [image, video],
        });
    });

    it("adds a formatted caption", () => {
        expect(makeGalleryContent([image, video], { body: "**hi**", formatted_body: "<strong>hi</strong>" })).toEqual({
            msgtype: "dm.filament.gallery",
            body: "**hi**",
            format: "org.matrix.custom.html",
            formatted_body: "<strong>hi</strong>",
            itemtypes: [image, video],
        });
    });

    it("can be read back by the display code", () => {
        const items = getGalleryItems(makeGalleryContent([image, video], { body: "Caption" }));
        expect(items).toEqual([
            { ...image, itemtype: undefined, msgtype: MsgType.Image },
            { ...video, itemtype: undefined, msgtype: MsgType.Video },
        ]);
    });
});

describe("makeSingleItemContent", () => {
    it("turns the item into a media message", () => {
        expect(makeSingleItemContent(video)).toEqual({
            msgtype: MsgType.Video,
            body: "second.mp4",
            info: video.info,
            url: video.url,
        });
    });

    it("sends a caption as the body, with the name of the file", () => {
        expect(makeSingleItemContent(image, { body: "*hi*", formatted_body: "<em>hi</em>" })).toEqual({
            msgtype: MsgType.Image,
            body: "*hi*",
            filename: "first.png",
            format: "org.matrix.custom.html",
            formatted_body: "<em>hi</em>",
            info: image.info,
            url: image.url,
        });
    });
});

describe("contentSize", () => {
    it("counts bytes rather than characters", () => {
        expect(contentSize({ body: "é" })).toBe('{"body":"é"}'.length + 1);
    });
});

describe("maxGalleryContentSize", () => {
    it("leaves room for encryption", () => {
        expect(maxGalleryContentSize(true)).toBeLessThan(maxGalleryContentSize(false));
        expect(maxGalleryContentSize(false)).toBeLessThan(65536);
        // Encrypting and encoding as base64 adds about a third
        expect((maxGalleryContentSize(true) * 4) / 3).toBeLessThan(maxGalleryContentSize(false));
    });
});

describe("galleryCountFor", () => {
    it.each([
        [2, 1],
        [MAX_GALLERY_SEND_ITEMS, 1],
        [MAX_GALLERY_SEND_ITEMS + 1, 2],
        [MAX_GALLERY_SEND_ITEMS * 2 + 1, 3],
    ])("sends %i items as %i galleries", (count, expected) => {
        expect(galleryCountFor(count)).toBe(expected);
    });
});

describe("splitGalleryItems", () => {
    const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
    const always = (): boolean => true;

    it("returns nothing for no items", () => {
        expect(splitGalleryItems([], always)).toEqual([]);
    });

    it("keeps one item on its own", () => {
        expect(splitGalleryItems([1], always)).toEqual([[1]]);
    });

    it("keeps up to the maximum number of items together", () => {
        expect(splitGalleryItems(range(MAX_GALLERY_SEND_ITEMS), always)).toEqual([range(MAX_GALLERY_SEND_ITEMS)]);
    });

    it("splits more than the maximum number of items evenly, in order", () => {
        const groups = splitGalleryItems(range(MAX_GALLERY_SEND_ITEMS + 1), always);
        expect(groups.map((group) => group.length)).toEqual([31, 30]);
        expect(groups.flat()).toEqual(range(MAX_GALLERY_SEND_ITEMS + 1));
    });

    it("splits into more groups when the items are too big", () => {
        const groups = splitGalleryItems(range(10), (group) => group.length <= 3);
        expect(groups.map((group) => group.length)).toEqual([3, 3, 2, 2]);
        expect(groups.flat()).toEqual(range(10));
    });

    it("sends items on their own when none fit together", () => {
        expect(splitGalleryItems(range(3), (group) => group.length === 1)).toEqual([[0], [1], [2]]);
    });
});
