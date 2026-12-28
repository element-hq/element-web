/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
Please see LICENSE files in the repository root for full details.
*/

import { expect, test } from "../../element-web-test";
import { doTokenRegistration } from "./utils";
import { legacyOAuthHomeserver } from "../../plugins/homeserver/synapse/legacyOAuthHomeserver.ts";

test.use(legacyOAuthHomeserver);

// tests for old-style SSO login, in which we exchange tokens with Synapse, and Synapse talks to an auth server
test.describe("SSO login", () => {
    // Synapse sets its OIDC session cookie as Secure, and WebKit on Linux drops Secure cookies set over plain http,
    // even for localhost, so the callback fails with "No session cookie found". macOS WebKit keeps them.
    test(
        "logs in with SSO and lands on the home screen",
        { tag: "@no-webkit" },
        async ({ page, homeserver }, testInfo) => {
            // If this test fails with a screen showing "Timeout connecting to remote server", it is most likely due to
            // your firewall settings: Synapse is unable to reach the OIDC server.
            //
            // If you are using ufw, try something like:
            //    sudo ufw allow in on docker0
            //
            await doTokenRegistration(page, homeserver, testInfo);
        },
    );

    test("shows several identity providers as a row of round buttons", { tag: "@screenshot" }, async ({ page }) => {
        await page.route("**/_matrix/client/*/login", (route) =>
            route.fulfill({
                json: {
                    flows: [
                        { type: "m.login.password" },
                        {
                            type: "m.login.sso",
                            identity_providers: ["apple", "github", "gitlab", "google"].map((brand) => ({
                                id: brand,
                                name: brand,
                                brand,
                            })),
                        },
                    ],
                },
            }),
        );
        await page.goto("/#/login");

        await expect(page.locator(".mx_SSOButtons")).toMatchScreenshot("sso-buttons.png");
    });
});
