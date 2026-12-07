/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { test, expect } from "../../element-web-test";
import { createBot, logIntoElement } from "./utils";
import { isDendrite } from "../../plugins/homeserver/dendrite";

const DEVICE_SIGNING_UPLOAD_URL = "**/_matrix/client/v3/keys/device_signing/upload";

test.describe("Complete security", () => {
    test.skip(isDendrite, "Dendrite lacks support for MSC3967 so requires additional auth here");
    test.use({
        displayName: "Jeff",
    });

    test.describe("Initial crypto setup", () => {
        test(
            "Shows an error if the cross-signing keys cannot be uploaded, and recovers on retry",
            { tag: ["@screenshot"] },
            async ({ page, credentials }) => {
                // Make the cross-signing key upload fail, so that the initial crypto setup after login errors out.
                // Use a 4xx rather than a 5xx: the js-sdk retries 5xx responses with backoff for about 30 seconds.
                await page.route(DEVICE_SIGNING_UPLOAD_URL, (route) =>
                    route.fulfill({
                        status: 400,
                        json: { errcode: "M_UNKNOWN", error: "Simulated failure" },
                    }),
                );

                // A fresh account has no cross-signing keys, so logging in shows the E2eSetup page
                await logIntoElement(page, credentials);

                const authPage = page.getByRole("main");
                // Starting the client after login (including loading the crypto wasm) can take several seconds
                await expect(authPage.getByRole("heading", { name: "Setting up keys" })).toBeVisible({
                    timeout: 15000,
                });
                await expect(authPage.getByText("Unable to set up keys")).toBeVisible();
                await expect(authPage.getByRole("button", { name: "Retry" })).toBeVisible();
                await expect(authPage.getByRole("button", { name: "Cancel" })).toBeVisible();

                await expect(authPage).toMatchScreenshot("initial-crypto-setup-error.png");

                // Once the server behaves again, retrying completes the setup and lands on the home page
                await page.unroute(DEVICE_SIGNING_UPLOAD_URL);
                await authPage.getByRole("button", { name: "Retry" }).click();
                await expect(page.getByRole("heading", { name: `Welcome ${credentials.displayName}` })).toBeVisible();
            },
        );
    });

    test(
        "Complete Security dialog appears correctly",
        { tag: "@screenshot" },
        async ({ page, credentials, homeserver }) => {
            await createBot(page, homeserver, credentials, true);
            await logIntoElement(page, credentials);
            await expect(page.getByRole("heading", { name: "Confirm your digital identity" })).toBeVisible();
            await expect(page.getByRole("main")).toMatchScreenshot("complete-security.png");
        },
    );

    test("should go straight to the welcome screen if we have no signed device", async ({
        page,
        homeserver,
        credentials,
    }) => {
        await logIntoElement(page, credentials);
        await expect(page.getByText("Welcome Jeff", { exact: true })).toBeVisible();
    });

    // see also "Verify device during login with SAS" in `verification.spec.ts`.
});
