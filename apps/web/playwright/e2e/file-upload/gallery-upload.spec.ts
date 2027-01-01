/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { test, expect } from "../../element-web-test";
import { getSampleFilePath } from "../../sample-files";

test.describe("Gallery upload", () => {
    // The sent gallery loads authenticated media, which needs the service worker. WebKit runs without one unless a
    // test asks for it (see playwright.config.ts).
    test.use({ serviceWorkers: "allow", displayName: "Alice", labsFlags: ["feature_send_galleries"] });

    test.beforeEach(async ({ page, app, user }) => {
        await app.client.createRoom({ name: "Holiday" });
        await app.viewRoomByName("Holiday");

        // Wait until configuration is finished
        await expect(page.getByText(`${user.displayName} created and configured the room.`)).toBeVisible();
    });

    test("sends several images as one gallery", async ({ page, app }) => {
        await app.setComposerInputFiles("room", [
            getSampleFilePath("riot.png"),
            getSampleFilePath("element.png"),
            getSampleFilePath("portrait-preview.svg"),
        ]);

        await page.getByRole("dialog").getByRole("button", { name: "Send as one gallery" }).click();

        const dialog = page.getByRole("dialog", { name: "Send as one gallery" });
        const items = dialog.getByRole("list", { name: "Gallery items" }).getByRole("listitem");
        await expect(items).toHaveCount(3);

        // Leave one image out, and add a caption
        await dialog.getByRole("button", { name: "Remove portrait-preview.svg" }).click();
        await expect(items).toHaveCount(2);
        await dialog.getByRole("textbox", { name: "Caption (optional)" }).fill("Our trip");
        await dialog.getByRole("button", { name: "Send gallery" }).click();

        // One message, with a tile per image and the caption under them. The gallery is the innermost list that
        // holds the images.
        const gallery = page
            .getByRole("list")
            .filter({ has: page.getByRole("img", { name: "riot.png" }) })
            .filter({ hasNot: page.getByRole("list") });
        await expect(gallery).toHaveCount(1);
        await expect(gallery.getByRole("listitem")).toHaveCount(2);
        await expect(gallery.getByRole("img", { name: "riot.png" })).toBeVisible();
        await expect(gallery.getByRole("img", { name: "element.png" })).toBeVisible();
        const message = page.getByRole("listitem").filter({ has: gallery });
        await expect(message.getByText("Our trip")).toBeVisible();
    });
});
