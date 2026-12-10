/*
Copyright 2024, 2025 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type Locator, type Page } from "@playwright/test";

import { test, expect } from "../../element-web-test";
import { Layout } from "../../../src/settings/enums/Layout";
import { SettingLevel } from "../../../src/settings/SettingLevel";

// Firefox headless lacks WebGL support https://bugzilla.mozilla.org/show_bug.cgi?id=1375585
test.describe("Location sharing", { tag: "@no-firefox" }, () => {
    const selectLocationShareTypeOption = (page: Page, shareType: string): Locator => {
        return page.getByTestId(`share-location-option-${shareType}`);
    };

    const submitShareLocation = (page: Page): Promise<void> => {
        return page.getByRole("button", { name: "Share location" }).click();
    };

    test.use({
        displayName: "Tom",
    });

    test.beforeEach(async ({ page }) => {
        await page.addInitScript(() => {
            window.localStorage.setItem("mx_lhs_size", "0");
        });
    });

    test(
        "sends and displays pin drop location message successfully",
        { tag: "@screenshot" },
        async ({ page, user, app }) => {
            const roomId = await app.client.createRoom({});
            await page.goto(`/#/room/${roomId}`);

            const composerOptions = await app.openMessageComposerOptions();
            await composerOptions.getByRole("menuitem", { name: "Location", exact: true }).click();

            await selectLocationShareTypeOption(page, "Pin").click();

            await page.locator("#mx_LocationPicker_map").click();

            await submitShareLocation(page);

            await page.getByLabel("Map marker").click();

            const dialog = page.getByRole("dialog");

            // wait for the dialog to be visible
            await expect(dialog).toBeVisible();

            // screenshot the map within the dialog, once its tiles have loaded and been drawn
            const map = dialog.getByRole("region", { name: "Map" });
            await expect(map).not.toHaveAttribute("aria-busy");
            await expect(map).toMatchScreenshot("location-pin-drop-message-map.png");

            await app.closeDialog();

            await expect(page.getByLabel("Map marker")).toBeVisible();
        },
    );

    test("sends a pin drop location as a reply", async ({ page, user, app }) => {
        const roomId = await app.client.createRoom({});
        await app.client.sendMessage(roomId, { msgtype: "m.text", body: "Where are you?" });
        await page.goto(`/#/room/${roomId}`);

        const originalTile = page.locator(".mx_EventTile", { hasText: "Where are you?" });
        await expect(originalTile).toBeVisible();
        await expect(async () => {
            await originalTile.hover();
            await originalTile.getByRole("button", { name: "Reply", exact: true }).click();
        }).toPass();
        await expect(page.getByText("Replying", { exact: true })).toBeVisible();

        const composerOptions = await app.openMessageComposerOptions();
        await composerOptions.getByRole("menuitem", { name: "Location", exact: true }).click();
        await selectLocationShareTypeOption(page, "Pin").click();
        await page.locator("#mx_LocationPicker_map").click();
        await submitShareLocation(page);

        // The location is sent as a reply to the message, and the composer is no longer replying
        const locationTile = page.locator(".mx_EventTile").last();
        await expect(locationTile.getByLabel("Map marker")).toBeVisible();
        await expect(locationTile.locator(".mx_ReplyChain")).toContainText("Where are you?");
        await expect(page.getByText("Replying", { exact: true })).not.toBeVisible();
    });

    test(
        "is prompted for and can consent to live location sharing",
        { tag: "@screenshot" },
        async ({ page, user, app, axe }) => {
            await app.viewRoomById(await app.client.createRoom({}));

            const composerOptions = await app.openMessageComposerOptions();
            await composerOptions.getByRole("menuitem", { name: "Location", exact: true }).click();
            const menu = page.locator(".mx_LocationShareMenu");

            await menu.getByRole("button", { name: "My live location" }).click();
            await menu.getByLabel("Enable live location sharing").check();

            axe.disableRules([
                "color-contrast", // XXX: Inheriting colour contrast issues from room view.
                "region", // XXX: ContextMenu managed=false does not provide a role.
            ]);
            await expect(axe).toHaveNoViolations();
            await expect(menu).toMatchScreenshot("location-live-share-dialog.png");
        },
    );

    test("displays a live location in the bubble layout", { tag: "@screenshot" }, async ({ page, user, app }) => {
        await app.settings.setValue("layout", null, SettingLevel.DEVICE, Layout.Bubble);
        const roomId = await app.client.createRoom({});
        await app.viewRoomById(roomId);

        // A share that has ended is as wide as a live one, and shows no map that has to load
        await app.client.sendStateEvent(
            roomId,
            "org.matrix.msc3672.beacon_info",
            {
                "live": true,
                "timeout": 1,
                "org.matrix.msc3488.ts": 1,
                "org.matrix.msc3488.asset": { type: "m.self" },
            },
            user.userId,
        );

        const tile = page.locator(".mx_EventTile", { hasText: "Live location ended" });
        await expect(tile.locator(".mx_MBeaconBody")).toMatchScreenshot("location-live-bubble-layout.png", {
            css: ".mx_MessageTimestamp { visibility: hidden; }",
        });
    });
});
