/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type EventType, type MsgType } from "matrix-js-sdk/src/types";

import { test, expect } from "../../element-web-test";
import { readSampleFileSync } from "../../sample-files";

const IMAGE_FILE = readSampleFileSync("element.png", null);
const IMAGE_NAMES = ["first.png", "second.png", "third.png"];

test.describe("Gallery messages", () => {
    // These tests load authenticated media, which needs the service worker. WebKit runs without one unless a
    // test asks for it (see playwright.config.ts).
    test.use({ serviceWorkers: "allow" });
    test.use({
        displayName: "Alan",
        room: async ({ app, user }, use) => {
            const roomId = await app.client.createRoom({ name: "Gallery" });
            await use({ roomId });
        },
    });

    test("shows a gallery and steps through its images in the lightbox", async ({ page, app, room }) => {
        const upload = await app.client.uploadContent(IMAGE_FILE, { name: "image.png", type: "image/png" });
        await app.client.sendEvent(room.roomId, null, "m.room.message" as EventType, {
            msgtype: "dm.filament.gallery" as MsgType,
            body: "Photos from the weekend",
            itemtypes: IMAGE_NAMES.map((name) => ({
                itemtype: "m.image",
                body: name,
                filename: name,
                url: upload.content_uri,
                info: { mimetype: "image/png", w: 256, h: 256 },
            })),
        });

        await app.viewRoomById(room.roomId);
        await app.timeline.scrollToBottom();

        // One message, with a tile per image and the caption under them
        const gallery = page.locator(".mx_MGalleryBody");
        await expect(gallery).toHaveCount(1);
        await expect(gallery.getByRole("listitem")).toHaveCount(3);
        for (const name of IMAGE_NAMES) {
            await expect(gallery.getByRole("img", { name })).toBeVisible();
        }
        await expect(gallery.getByText("Photos from the weekend")).toBeVisible();

        await gallery.getByRole("img", { name: "second.png" }).click();

        const lightbox = page.getByRole("dialog", { name: "Image view" });
        const previous = lightbox.getByRole("button", { name: "Previous" });
        const next = lightbox.getByRole("button", { name: "Next" });
        await expect(lightbox.getByRole("img", { name: "second.png" })).toBeVisible();

        await next.click();
        await expect(lightbox.getByRole("img", { name: "third.png" })).toBeVisible();
        await expect(next).not.toBeVisible();

        await previous.click();
        await expect(lightbox.getByRole("img", { name: "second.png" })).toBeVisible();
        await page.keyboard.press("ArrowLeft");
        await expect(lightbox.getByRole("img", { name: "first.png" })).toBeVisible();
    });

    test("shows the hidden images of a gallery and hides them again", async ({ page, app, room }) => {
        const upload = await app.client.uploadContent(IMAGE_FILE, { name: "image.png", type: "image/png" });
        await app.client.sendEvent(room.roomId, null, "m.room.message" as EventType, {
            msgtype: "dm.filament.gallery" as MsgType,
            body: "",
            itemtypes: Array.from({ length: 7 }, (_, i) => ({
                itemtype: "m.image",
                body: `image-${i + 1}.png`,
                url: upload.content_uri,
                info: { mimetype: "image/png", w: 256, h: 256 },
            })),
        });

        await app.viewRoomById(room.roomId);
        await app.timeline.scrollToBottom();

        const gallery = page.locator(".mx_MGalleryBody");
        await expect(gallery.getByRole("listitem")).toHaveCount(5);

        await gallery.getByRole("button", { name: "Show 2 more" }).click();
        await expect(gallery.getByRole("listitem")).toHaveCount(7);
        await expect(gallery.getByRole("img", { name: "image-7.png" })).toBeVisible();

        await gallery.getByRole("button", { name: "Show less" }).click();
        await expect(gallery.getByRole("listitem")).toHaveCount(5);
        await expect(gallery.getByRole("button", { name: "Show 2 more" })).toBeFocused();
        await expect(gallery.getByRole("button", { name: "Show less" })).not.toBeVisible();
    });
});
