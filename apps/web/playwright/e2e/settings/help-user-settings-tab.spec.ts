/*
Copyright 2026 Viktor Shchelochkov

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { test, expect } from "../../element-web-test";

test.describe("Help & About user settings tab", () => {
    test.use({
        displayName: "Alice",
    });

    test("should be rendered properly", { tag: "@screenshot" }, async ({ app, page, user }) => {
        await page.setViewportSize({ width: 1024, height: 1400 });
        const tab = await app.settings.openUserSettings("Help & About");
        await expect(tab.getByRole("button", { name: "Check for update" })).toBeVisible();

        // The versions change from build to build, so replace them with fixed ones to keep the screenshot stable
        const versions = tab.getByText("Crypto version:");
        await expect(versions).not.toContainText("unknown");
        await versions.evaluate((element) => {
            const [appVersion, cryptoVersion] = [...element.childNodes].filter(
                (node) => node.nodeType === Node.TEXT_NODE,
            );
            appVersion.textContent = appVersion.textContent!.replace(/: .*/, ": 1.0.0");
            cryptoVersion.textContent = cryptoVersion.textContent!.replace(
                /: .*/,
                ": Rust SDK 0.0.0 (0000000), Vodozemac 0.0.0",
            );
        });

        await expect(tab).toMatchScreenshot("help-about.png", {
            // Contains the homeserver's port, which changes from run to run
            mask: [tab.getByText(/^Account provider is /).locator("code")],
        });
    });
});
