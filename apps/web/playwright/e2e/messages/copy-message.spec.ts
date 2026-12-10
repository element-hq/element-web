/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Page } from "@playwright/test";

import { test, expect } from "../../element-web-test";

/** Read one format from the clipboard, which must hold it. */
async function readClipboard(page: Page, type: "text/html" | "text/plain"): Promise<string> {
    return page.evaluate(async (type) => {
        const [item] = await navigator.clipboard.read();
        return (await item.getType(type)).text();
    }, type);
}

/** Wait for the plain text on the clipboard. Reading throws while the app is still writing, so retry on errors too. */
async function expectPlainText(page: Page, text: string): Promise<void> {
    await expect(async () => expect(await readClipboard(page, "text/plain")).toBe(text)).toPass({ timeout: 5000 });
}

test.describe("Copy message", () => {
    test.use({
        displayName: "Alice",
        room: async ({ app, user }, use) => {
            const roomId = await app.client.createRoom({ name: "Copy room" });
            await use({ roomId });
        },
    });

    test.beforeEach(async ({ app, room }) => {
        await app.viewRoomById(room.roomId);
        await app.client.sendMessage(room.roomId, {
            msgtype: "m.text",
            body: "not what is shown",
            format: "org.matrix.custom.html",
            formatted_body: "State: <strong>bad</strong> <code>BAD_CREDENTIALS</code>",
        });
    });

    test("should copy a formatted message from the action bar", async ({ page }) => {
        await page.getByRole("listitem").getByText("BAD_CREDENTIALS").hover();
        const actionBar = page.getByRole("toolbar", { name: "Message actions" });
        await actionBar.getByRole("button", { name: "Copy", exact: true }).click();

        await expect(actionBar.getByRole("button", { name: "Copied!" })).toBeVisible();
        await expectPlainText(page, "State: **bad** `BAD_CREDENTIALS`");
        const html = await readClipboard(page, "text/html");
        expect(html).toContain("<strong>bad</strong>");
        expect(html).toContain("<code>BAD_CREDENTIALS</code>");
    });
});
