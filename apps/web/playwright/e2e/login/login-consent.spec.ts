/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type Page } from "@playwright/test";
import { buildConfigJson } from "@element-hq/element-web-playwright-common";

import { expect, hideReleaseAnnouncements, test } from "../../element-web-test";
import { selectHomeserver } from "../utils";
import { type Credentials, type HomeserverInstance } from "../../plugins/homeserver";
import { isDendrite } from "../../plugins/homeserver/dendrite";
import { createBot, createRoom, logOutOfElement } from "../crypto/utils.ts";

// This test requires fixed credentials for the device signing keys below to work
const username = "user1234";
const password = "p4s5W0rD";

// Pre-generated dummy signing keys to create an account that has signing keys set.
// Note the signatures are specific to the username and must be valid or the HS will reject the keys.
const DEVICE_SIGNING_KEYS_BODY = {
    master_key: {
        keys: {
            "ed25519:6qCouJsi2j7DzOmpxPTBALpvDTqa8p2mjrQR2P8wEbg": "6qCouJsi2j7DzOmpxPTBALpvDTqa8p2mjrQR2P8wEbg",
        },
        signatures: {
            "@user1234:localhost": {
                "ed25519:6qCouJsi2j7DzOmpxPTBALpvDTqa8p2mjrQR2P8wEbg":
                    "mvwqsYiGa2gPH6ueJsiJnceHMrZhf1pqIMGxkvKisN3ucz8sU7LwyzndbYaLkUKEDx1JuOKFfZ9Mb3mqc7PMBQ",
                "ed25519:SRHVWTNVBH":
                    "HVGmVIzsJe3d+Un/6S9tXPsU7YA8HjZPdxogVzdjEFIU8OjLyElccvjupow0rVWgkEqU8sO21LIHw9cWRZEmDw",
            },
        },
        usage: ["master"],
        user_id: "@user1234:localhost",
    },
    self_signing_key: {
        keys: {
            "ed25519:eqzRly4S1GvTA36v48hOKokHMtYBLm02zXRgPHue5/8": "eqzRly4S1GvTA36v48hOKokHMtYBLm02zXRgPHue5/8",
        },
        signatures: {
            "@user1234:localhost": {
                "ed25519:6qCouJsi2j7DzOmpxPTBALpvDTqa8p2mjrQR2P8wEbg":
                    "M2rt5xs+23egbVUwUcZuU7pMpn0chBNC5rpdyZGayfU3FDlx1DbopbakIcl5v4uOSGMbqUotyzkE6CchB+dgDw",
            },
        },
        usage: ["self_signing"],
        user_id: "@user1234:localhost",
    },
    user_signing_key: {
        keys: {
            "ed25519:h6C7sonjKSSa/VMvmpmFnwMA02H2rKIMSYZ2ddwgJn4": "h6C7sonjKSSa/VMvmpmFnwMA02H2rKIMSYZ2ddwgJn4",
        },
        signatures: {
            "@user1234:localhost": {
                "ed25519:6qCouJsi2j7DzOmpxPTBALpvDTqa8p2mjrQR2P8wEbg":
                    "5ZMJ7SG2qr76vU2nITKap88AxLZ/RZQmF/mBcAcVZ9Bknvos3WQp8qN9jKuiqOHCq/XpPORA6XBmiDIyPqTFAA",
            },
        },
        usage: ["user_signing"],
        user_id: "@user1234:localhost",
    },
    auth: {
        type: "m.login.password",
        identifier: { type: "m.id.user", user: "@user1234:localhost" },
        password: password,
    },
};

async function login(page: Page, homeserver: HomeserverInstance, credentials: Credentials) {
    await page.getByRole("link", { name: "Sign in" }).click();
    await selectHomeserver(page, homeserver.baseUrl);

    await page.getByRole("textbox", { name: "Username" }).fill(credentials.username);
    await page.getByPlaceholder("Password").fill(credentials.password!);
    await page.getByRole("button", { name: "Sign in" }).click();
}

// This test suite uses the same userId for all tests in the suite
// due to DEVICE_SIGNING_KEYS_BODY being specific to that userId,
// so we restart the Synapse container to make it forget everything.
test.use({
    config: {
        // The only thing that we really *need* (otherwise Element refuses to load) is a default homeserver.
        // We point that to a guaranteed-invalid domain.
        default_server_config: {
            "m.homeserver": {
                base_url: "https://server.invalid",
            },
        },
    },
    context: async ({ context, homeserver }, use) => {
        // Restart the homeserver to wipe its in-memory db so we can reuse the same user ID without cross-signing prompts
        await homeserver.restart();
        await use(context);
    },
    credentials: async ({ context, homeserver }, use) => {
        const displayName = "Dave";
        const credentials = await homeserver.registerUser(username, password, displayName);
        console.log(`Registered test user @user:localhost with displayname ${displayName}`);

        // No need to restart the homeserver afterwards: the context fixture above restarts it before each test
        await use({
            ...credentials,
            displayName,
        });
    },
});

test.describe("Login", () => {
    test.describe("Password login", () => {
        test.skip(isDendrite, "Dendrite lacks support for MSC3967 so requires additional auth here");

        test("Loads the welcome page by default; then logs in with an existing account and lands on the home screen", async ({
            credentials,
            page,
            homeserver,
            axe,
        }) => {
            await page.goto("/");

            // Should give us the welcome page initially
            await expect(page.getByRole("heading", { name: "Be in your element" })).toBeVisible();

            // Start the login process
            await expect(axe).toHaveNoViolations();
            await page.getByRole("link", { name: "Sign in" }).click();

            // first pick the homeserver, as otherwise the user picker won't be visible
            await selectHomeserver(page, homeserver.baseUrl);

            await page.getByRole("button", { name: "Edit" }).click();

            // select the default server again
            await page.locator(".mx_StyledRadioButton").first().click();
            await page.getByRole("button", { name: "Continue", exact: true }).click();
            await expect(page.locator(".mx_ServerPickerDialog")).toHaveCount(0);
            await expect(page.locator(".mx_Spinner")).toHaveCount(0);
            // name of default server
            await expect(page.locator(".mx_ServerPicker_server")).toHaveText("server.invalid");

            // switch back to the custom homeserver
            await selectHomeserver(page, homeserver.baseUrl);

            await expect(page.getByRole("textbox", { name: "Username" })).toBeVisible();
            // The Sign in button is disabled whilst the homeserver is checked, wait for it to finish transitioning
            // back to its enabled colours, otherwise axe may flag the intermediate colours as having too low contrast
            const signInButton = page.getByRole("button", { name: "Sign in" });
            await expect(signInButton).toBeEnabled();
            await expect.poll(() => signInButton.evaluate((el) => el.getAnimations().length)).toBe(0);
            await expect(axe).toHaveNoViolations();

            await page.getByRole("textbox", { name: "Username" }).fill(credentials.username);
            await page.getByPlaceholder("Password").fill(credentials.password!);
            await signInButton.click();

            await expect(page).toHaveURL(/\/#\/home$/);
        });

        test("Follows the original link after login", async ({ page, homeserver, credentials }) => {
            await page.goto("/#/room/!room:id"); // should redirect to the welcome page
            await login(page, homeserver, credentials);

            await expect(page).toHaveURL(/\/#\/room\/!room:id$/);
            await expect(page.getByRole("button", { name: "Join the discussion" })).toBeVisible();
        });

        test.describe("verification after login", () => {
            test("Shows verification prompt after login if signing keys are set up, not skippable by default", async ({
                page,
                homeserver,
                request,
                credentials,
            }) => {
                const res = await request.post(`${homeserver.baseUrl}/_matrix/client/v3/keys/device_signing/upload`, {
                    headers: { Authorization: `Bearer ${credentials.accessToken}` },
                    data: DEVICE_SIGNING_KEYS_BODY,
                });
                if (res.status() / 100 !== 2) {
                    console.log("Uploading dummy keys failed", await res.json());
                }
                expect(res.status() / 100).toEqual(2);

                await page.goto("/");
                await login(page, homeserver, credentials);

                await expect(
                    page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                ).toBeVisible();

                await expect(page.getByRole("button", { name: "Skip verification for now" })).not.toBeVisible();
            });

            test.describe("with force_verification off", () => {
                test.use({
                    config: {
                        force_verification: false,
                    },
                });

                test("Shows skippable verification prompt after login if signing keys are set up", async ({
                    page,
                    homeserver,
                    request,
                    credentials,
                }) => {
                    const res = await request.post(
                        `${homeserver.baseUrl}/_matrix/client/v3/keys/device_signing/upload`,
                        {
                            headers: { Authorization: `Bearer ${credentials.accessToken}` },
                            data: DEVICE_SIGNING_KEYS_BODY,
                        },
                    );
                    if (res.status() / 100 !== 2) {
                        console.log("Uploading dummy keys failed", await res.json());
                    }
                    expect(res.status() / 100).toEqual(2);

                    await page.goto("/");
                    await login(page, homeserver, credentials);

                    await expect(
                        page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                    ).toBeVisible();

                    await expect(page.getByRole("button", { name: "Skip verification for now" })).toBeVisible();
                });

                test("should not force verification on reload if force_verification is enabled after login", async ({
                    page,
                    homeserver,
                    request,
                    credentials,
                }) => {
                    const res = await request.post(
                        `${homeserver.baseUrl}/_matrix/client/v3/keys/device_signing/upload`,
                        {
                            headers: { Authorization: `Bearer ${credentials.accessToken}` },
                            data: DEVICE_SIGNING_KEYS_BODY,
                        },
                    );
                    expect(res.status() / 100).toEqual(2);

                    // Log in while force_verification is off, and skip verification
                    await page.goto("/");
                    await login(page, homeserver, credentials);

                    await expect(
                        page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                    ).toBeVisible();
                    await page.getByRole("button", { name: "Skip verification for now" }).click();
                    await page.getByRole("button", { name: "I'll verify later" }).click();
                    await expect(page.locator(".mx_MatrixChat")).toBeVisible();

                    // The deployment now turns force_verification on. A page-level route takes
                    // precedence over the context-level one registered by the `config` fixture.
                    await page.route("/config.json*", (route) =>
                        route.fulfill({
                            json: buildConfigJson(
                                homeserver.baseUrl,
                                hideReleaseAnnouncements({ force_verification: true }),
                            ),
                        }),
                    );

                    await page.reload();

                    // The session existed before enforcement was enabled, so it goes straight
                    // to the logged-in view rather than the verification screen
                    await expect(page.locator(".mx_MatrixChat")).toBeVisible();
                    await expect(
                        page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                    ).not.toBeVisible();

                    // To validate that the config actually changed (e.g. force_verification == true),
                    // simulate as if the session was logged with force_verification == true and check
                    // if the identity confirmation screen is now shown without the ability to skip
                    await page.evaluate(() => localStorage.setItem("force_verification_on_at_login", "true"));
                    await page.reload();

                    await expect(
                        page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                    ).toBeVisible();
                    await expect(page.getByRole("button", { name: "Skip verification for now" })).not.toBeVisible();
                });
            });

            test.describe("with force_verification on", () => {
                test.use({
                    config: {
                        force_verification: true,
                    },
                });

                test("Shows unskippable verification prompt after login if signing keys are set up", async ({
                    page,
                    homeserver,
                    request,
                    credentials,
                }) => {
                    console.log(`uid ${credentials.userId} body`, DEVICE_SIGNING_KEYS_BODY);
                    const res = await request.post(
                        `${homeserver.baseUrl}/_matrix/client/v3/keys/device_signing/upload`,
                        {
                            headers: { Authorization: `Bearer ${credentials.accessToken}` },
                            data: DEVICE_SIGNING_KEYS_BODY,
                        },
                    );
                    if (res.status() / 100 !== 2) {
                        console.log("Uploading dummy keys failed", await res.json());
                    }
                    expect(res.status() / 100).toEqual(2);

                    await page.goto("/");
                    await login(page, homeserver, credentials);

                    const h2 = page.getByRole("heading", { name: "Confirm your digital identity", level: 2 });
                    await expect(h2).toBeVisible();

                    await expect(h2.locator(".mx_CompleteSecurity_skip")).toHaveCount(0);
                });

                test("Continues to show verification prompt after cancelling device verification", async ({
                    page,
                    homeserver,
                    credentials,
                }) => {
                    // Create a different device which is cross-signed, meaning we need to verify this device
                    await createBot(page, homeserver, credentials, true);

                    // Load the page and see that we are asked to verify
                    await page.goto("/#/welcome");
                    await login(page, homeserver, credentials);
                    let h2 = page.getByRole("heading", { name: "Confirm your digital identity", level: 2 });
                    await expect(h2).toBeVisible();

                    // Click "Use another device"
                    await page.getByRole("button", { name: "Use another device" }).click();

                    // Cancel the new dialog
                    await page.getByRole("button", { name: "Close dialog" }).click();

                    // Check that we are still being asked to verify
                    h2 = page.getByRole("heading", { name: "Confirm your digital identity", level: 2 });
                    await expect(h2).toBeVisible();
                });
            });

            test(
                "Can reset identity to become verified",
                { tag: ["@screenshot"] },
                async ({ page, homeserver, request, credentials }) => {
                    // Log in
                    const res = await request.post(
                        `${homeserver.baseUrl}/_matrix/client/v3/keys/device_signing/upload`,
                        {
                            headers: { Authorization: `Bearer ${credentials.accessToken}` },
                            data: DEVICE_SIGNING_KEYS_BODY,
                        },
                    );
                    if (!res.ok()) {
                        console.log(`Uploading dummy keys failed with HTTP status ${res.status}`, await res.json());
                        throw new Error("Uploading dummy keys failed");
                    }

                    await page.goto("/");
                    await login(page, homeserver, credentials);

                    await expect(
                        page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                    ).toBeVisible();

                    // Start the reset process
                    await page.getByRole("button", { name: "Can't confirm?" }).click();

                    await expect(
                        page.getByRole("heading", { name: "You need to reset your digital identity" }),
                    ).toBeVisible();

                    await expect(page).toMatchScreenshot("no_chats.png");

                    // First sign out and start again
                    await page.locator("#mx_Dialog_Container").getByRole("button", { name: "Sign out" }).click();

                    await login(page, homeserver, credentials);
                    await expect(
                        page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                    ).toBeVisible();
                    await page.getByRole("button", { name: "Can't confirm?" }).click();

                    // Then click outside the dialog and restart
                    await page.locator("body").click({ force: true, position: { x: 1, y: 1 } });
                    await page.getByRole("button", { name: "Can't confirm?" }).click();

                    // Finally we actually continue
                    await page.getByRole("button", { name: "Continue" }).click();
                    await page.getByPlaceholder("Password").fill(credentials.password!);
                    await page.getByRole("button", { name: "Continue" }).click();

                    // We end up at the Home screen
                    await expect(page).toHaveURL(/\/#\/home$/, { timeout: 10000 });
                    await expect(page.getByRole("heading", { name: "Welcome Dave", exact: true })).toBeVisible();
                },
            );

            test(
                "Reset identity warning is slightly more alarming if we have encrypted chats",
                { tag: ["@screenshot"] },
                async ({ page, homeserver, credentials }) => {
                    // Given we have an encrypted chat
                    await page.goto("/#/welcome");
                    await login(page, homeserver, credentials);
                    await expect(page).toHaveURL(/\/#\/home$/);
                    await expect(page.getByRole("navigation", { name: "Room list" })).toBeVisible();
                    await createRoom(page, "My encrypted room", true);
                    await logOutOfElement(page, true);

                    // When we log in and ask to reset our identity
                    await page.goto("/#/welcome");
                    await login(page, homeserver, credentials);

                    await expect(
                        page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                    ).toBeVisible();
                    await page.getByRole("button", { name: "Can't confirm?" }).click();

                    // Then we see the standard warning saying we have no other
                    // devices, but we do have encrypted chats.
                    await expect(
                        page.getByRole("heading", { name: "You need to reset your digital identity" }),
                    ).toBeVisible();

                    await expect(page).toMatchScreenshot("you_need_to_reset.png");
                },
            );

            test(
                "Reset identity warning is more alarming if we have other devices",
                { tag: ["@screenshot"] },
                async ({ page, homeserver, credentials }) => {
                    // Given we have another device
                    await createBot(page, homeserver, credentials, true);

                    // When we log in and ask to reset our identity
                    await page.goto("/#/welcome");
                    await login(page, homeserver, credentials);

                    await expect(
                        page.getByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                    ).toBeVisible();
                    await page.getByRole("button", { name: "Can't confirm?" }).click();

                    // Then we see the warning about the damage this could do
                    // because we have other devices.
                    await expect(
                        page.getByRole("heading", {
                            name: "Can't confirm? You’ll need to reset your digital identity.",
                        }),
                    ).toBeVisible();

                    await expect(page).toMatchScreenshot("cant_confirm.png");
                },
            );
        });
    });

    test.describe("logout", () => {
        test("should go to welcome page on logout", async ({ page, app, user }) => {
            await page.getByRole("button", { name: "User menu" }).click();
            await expect(page.getByText(user.displayName!, { exact: true })).toBeVisible();

            // Let the client finish starting up before logging out
            await expect.poll(() => app.client.evaluate((cli) => cli.isInitialSyncComplete())).toBe(true);
            await page.getByRole("menu", { name: "User menu" }).getByRole("menuitem", { name: "All settings" }).click();
            await page.getByRole("button", { name: "Remove this device" }).click();
            await page.getByRole("button", { name: "Remove this device anyway" }).click();
            await expect(page).toHaveURL(/\/#\/welcome$/);
        });
    });
});
