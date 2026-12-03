/*
 * Copyright 2026 Rick van Hattem
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE in the repository root for full details.
 */

import { type Locator } from "@playwright/test";

import { expect, test } from "../../element-web-test";
import { SettingLevel } from "../../../src/settings/SettingLevel";

const CODE_MESSAGE = "G-482913 is your Google verification code.";

test.describe("Copying codes from the text of a message", () => {
    test.use({
        displayName: "Alice",
        botCreateOpts: {
            displayName: "SMS bridge",
            autoAcceptInvites: true,
        },
    });

    let codeTile: Locator;

    test.beforeEach(async ({ page, app, bot }) => {
        const roomId = await app.client.createRoom({ name: "SMS" });
        await app.client.inviteUser(roomId, bot.credentials!.userId);
        await bot.joinRoom(roomId);
        await bot.sendMessage(roomId, { msgtype: "m.notice", body: CODE_MESSAGE });
        await app.viewRoomById(roomId);
        codeTile = page.locator(".mx_EventTile").filter({ hasText: CODE_MESSAGE });
    });

    test("copies a code with a click on the digits", async ({ page, app }) => {
        const digits = codeTile.getByText("482913", { exact: true });
        await digits.hover();
        await expect(page.getByRole("tooltip", { name: "Click to copy" })).toBeVisible();

        await digits.click();
        // The copy is asynchronous, so wait for the confirmation before reading the clipboard.
        await expect(page.getByRole("tooltip", { name: "Copied!" })).toBeVisible();
        expect(await app.getClipboard()).toBe("482913");
    });

    test("copies a code with a click on the icon that appears on hover", async ({ app }) => {
        await codeTile.getByText("482913", { exact: true }).hover();
        await codeTile.getByRole("button", { name: "Copy 482913" }).click();
        await expect(codeTile.getByRole("button", { name: "Copied!" })).toBeVisible();
        expect(await app.getClipboard()).toBe("482913");
    });

    test("copies a code with the keyboard", async ({ page, app }) => {
        await codeTile.getByRole("button", { name: "Copy 482913" }).focus();
        await page.keyboard.press("Enter");
        await expect(codeTile.getByRole("button", { name: "Copied!" })).toBeFocused();
        expect(await app.getClipboard()).toBe("482913");
    });

    test("keeps the text of the message in one piece when it is selected", async () => {
        const selection = await codeTile.locator(".mx_EventTile_body").evaluate((body) => {
            window.getSelection()!.selectAllChildren(body);
            return window.getSelection()!.toString();
        });
        expect(selection).toBe(CODE_MESSAGE);
    });

    test("leaves codes alone when the setting is off", async ({ app }) => {
        const button = codeTile.getByRole("button", { name: "Copy 482913" });
        await expect(button).toBeAttached();

        await app.settings.setValue("TextualBody.enableClickToCopy", null, SettingLevel.ACCOUNT, false);

        await expect(button).not.toBeAttached();
    });
});
