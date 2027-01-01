/*
Copyright 2024 New Vector Ltd.
Copyright 2024 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { test, expect } from "../../element-web-test";

test(`shows error page if browser lacks Intl support`, { tag: "@screenshot" }, async ({ page }) => {
    await page.addInitScript({ content: `delete window.Intl;` });
    await page.goto("/");

    // Lack of Intl support causes the app bundle to fail to load, so we get the iframed
    // static error page and need to explicitly look in the iframe because Playwright doesn't
    // recurse into iframes when looking for elements
    const header = page.frameLocator("iframe").getByText("Unsupported browser");
    await expect(header).toBeVisible();

    await expect(page).toMatchScreenshot("unsupported-browser.png");
});

test(`shows error page if browser lacks WebAssembly support`, { tag: "@screenshot" }, async ({ page }) => {
    await page.addInitScript({ content: `delete window.WebAssembly;` });
    await page.goto("/");

    // Lack of WebAssembly support doesn't cause the bundle to fail loading, so we get
    // CompatibilityView, i.e. no iframes.
    const header = page.getByText("Element does not support this browser");
    await expect(header).toBeVisible();

    await expect(page).toMatchScreenshot("unsupported-browser-CompatibilityView.png");
});

// The app's entry module: `src/vector/index.ts` from the dev server, `bundles/index.<hash>.js` once built
const APP_ENTRY = /\/(src\/vector\/index\.ts|bundles\/index\.[0-9a-f]+\.js)$/;

test("shows error page if browser cannot run the app's code at all", async ({ page }) => {
    // As in a browser without the syntax the app uses. One without module scripts would not run it either.
    await page.route(APP_ENTRY, (route) => route.fulfill({ contentType: "text/javascript", body: "class {" }));
    await page.goto("/");

    const header = page.frameLocator("iframe").getByText("Unsupported browser");
    await expect(header).toBeVisible();
});

test("shows error page if the app's code does not load", async ({ page }) => {
    await page.route(APP_ENTRY, (route) => route.abort());
    await page.goto("/");

    const header = page.frameLocator("iframe").getByRole("heading", { name: "Unable to load" });
    await expect(header).toBeVisible();
});

test("does not show an error page for a browser which runs the app's code", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    // The app's entry module has run by the time the page is loaded, and no static error page was added
    expect(await page.evaluate(() => (window as { mxAppCodeRuns?: boolean }).mxAppCodeRuns)).toBe(true);
    await expect(page.locator('iframe[src^="static/"]')).toHaveCount(0);
});
