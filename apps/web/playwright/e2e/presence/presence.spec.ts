/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { test, expect } from "../../element-web-test";

test.describe("Presence tests", () => {
    test.use({
        displayName: "Janet",
        botCreateOpts: { displayName: "Bob" },
    });

    test.describe("bob unreachable", () => {
        test("renders unreachable presence state correctly", async ({ page, app, user, bot: bob }) => {
            await app.client.createRoom({ name: "My Room", invite: [bob.credentials!.userId] });
            await app.viewRoomByName("My Room");

            await bob.evaluate(async (client) => {
                client.stopClient();
            });

            // Add the unreachable presence to the next /sync response only
            await page.route(
                `**/sync*`,
                async (route) => {
                    // Ask the server to answer at once, rather than holding the request until something happens
                    const url = new URL(route.request().url());
                    url.searchParams.set("timeout", "0");
                    const response = await route.fetch({ url: url.toString() });
                    await route.fulfill({
                        json: {
                            ...(await response.json()),
                            presence: {
                                events: [
                                    {
                                        type: "m.presence",
                                        sender: bob.credentials!.userId,
                                        content: {
                                            presence: "io.element.unreachable",
                                            currently_active: false,
                                        },
                                    },
                                ],
                            },
                        },
                    });
                },
                { times: 1 },
            );

            // The sync request already in flight when the route was added is not intercepted, and only returns when
            // something happens. Creating a room ends it, and the client's next request is the intercepted one.
            const presenceDelivered = page.waitForResponse(
                async (response) =>
                    response.url().includes("/sync") && (await response.text()).includes("io.element.unreachable"),
                { timeout: 10000 },
            );
            await app.client.createRoom({});
            await presenceDelivered;

            const memberlist = await app.toggleMemberlistPanel();
            await memberlist.locator(".mx_MemberTileView").filter({ hasText: "Bob" }).click();
            await expect(
                page.locator(".mx_UserInfo").getByText("Account provider of the user is unreachable"),
            ).toBeVisible();
        });
    });
});
