/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { test, expect } from "../../element-web-test";

test.describe("Jitsi widget page", () => {
    test("shows the prompt to join the conference when opened on its own", async ({ page }) => {
        // Without a parent client to talk to, as when popped out of Element into a browser tab
        await page.goto(
            "/jitsi.html#conferenceDomain=jitsi.example.org&conferenceId=ExampleRoom&userId=@alice:localhost",
        );

        const prompt = page.locator(".joinConferencePrompt");
        await expect(prompt.getByRole("heading", { name: "Jitsi Video Conference" })).toBeVisible();
        await expect(prompt.getByRole("button", { name: "Join Conference" })).toBeVisible();
        // The page adds the icon itself, so that its CSS can colour it
        await expect(prompt.locator("svg")).toBeVisible();
    });
});
