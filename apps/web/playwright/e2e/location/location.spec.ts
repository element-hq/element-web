/*
Copyright 2024, 2025 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type Locator, type Page } from "@playwright/test";

import { test, expect } from "../../element-web-test";
import { readSampleFileSync } from "../../sample-files";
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
    test(
        "shows who is sharing their live location in the list and in your own sharing status",
        { tag: "@screenshot" },
        async ({ page, context, user, app, bot }) => {
            // Your live location comes from your device, and your share ends if it can't be read
            await context.grantPermissions(["geolocation"]);
            await context.setGeolocation({ latitude: 51.5007, longitude: -0.1246 });

            const { content_uri: avatarUrl } = await app.client.uploadContent(readSampleFileSync("element.png", null), {
                type: "image/png",
            });
            await app.client.setAvatarUrl(avatarUrl);

            const roomId = await app.client.createRoom({
                invite: [bot.credentials!.userId],
                // The raw API leaves sharing a live location to moderators
                power_level_content_override: { events: { "org.matrix.msc3672.beacon_info": 0 } },
            });
            await bot.joinRoom(roomId);

            // Bob shares the live location of a place rather than his own, so it shows an icon instead of his avatar
            const timestamp = Date.now();
            const { event_id: beaconInfoId } = await bot.sendStateEvent(
                roomId,
                "org.matrix.msc3672.beacon_info",
                {
                    "description": "Meeting point",
                    "live": true,
                    "timeout": 60 * 60 * 1000,
                    "org.matrix.msc3488.ts": timestamp,
                    "org.matrix.msc3488.asset": { type: "m.pin" },
                },
                bot.credentials!.userId,
            );
            await bot.sendEvent(roomId, null, "org.matrix.msc3672.beacon", {
                "org.matrix.msc3488.location": { uri: "geo:51.5081,-0.0759" },
                "org.matrix.msc3488.ts": timestamp,
                "m.relates_to": { rel_type: "m.reference", event_id: beaconInfoId },
            });

            await app.viewRoomById(roomId);
            const composerOptions = await app.openMessageComposerOptions();
            await composerOptions.getByRole("menuitem", { name: "Location", exact: true }).click();
            const menu = page.locator(".mx_LocationShareMenu");
            await menu.getByRole("button", { name: "My live location" }).click();
            await menu.getByLabel("Enable live location sharing").check();
            await menu.getByRole("button", { name: "OK", exact: true }).click();
            await submitShareLocation(page);

            await page.getByLabel("Map marker").first().click();
            const dialog = page.getByRole("dialog");
            await dialog.getByRole("button", { name: "View list" }).click();

            const list = dialog.getByRole("list");
            await expect(list.getByRole("listitem")).toHaveCount(2);
            const ownStatus = dialog.locator(".mx_DialogOwnBeaconStatus");
            await expect(ownStatus.getByText("Live location enabled")).toBeVisible();
            const photos = [
                list.getByRole("listitem").filter({ hasText: "Tom" }).locator("img"),
                ownStatus.locator("img"),
            ];
            for (const photo of photos) {
                await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
            }

            // Hide the times, which move on as the test runs, and the map, whose tiles come from the network
            const css = `
                .mx_BeaconStatus_expiryTime, .mx_LiveTimeRemaining, .mx_BeaconListItem_lastUpdated, .maplibregl-map {
                    visibility: hidden !important;
                }
            `;
            await expect(list).toMatchScreenshot("location-live-share-list.png", { css });
            await expect(ownStatus).toMatchScreenshot("location-live-share-own-status.png", { css });
        },
    );
});
