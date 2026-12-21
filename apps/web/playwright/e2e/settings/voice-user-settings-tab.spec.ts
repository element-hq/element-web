/*
Copyright 2026 Viktor Shchelochkov

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { test, expect } from "../../element-web-test";

test.describe("Voice & Video user settings tab", () => {
    test.use({
        displayName: "Bob",
    });

    test(
        "should be rendered properly",
        // Only Chrome is given fake media devices
        { tag: ["@screenshot", "@no-firefox", "@no-webkit"] },
        async ({ app, page, user, axe }) => {
            await page.setViewportSize({ width: 1024, height: 1400 });
            const tab = await app.settings.openUserSettings("Voice & Video");
            // The devices load after the rest of the tab
            await expect(tab.getByRole("combobox", { name: "Microphone" })).toBeVisible();
            await expect(tab).toMatchScreenshot("voice-user-settings-tab.png");

            await expect(axe).toHaveNoViolations();
        },
    );
});
