/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type GeneratedSecretStorageKey } from "matrix-js-sdk/src/crypto-api";

import { test, expect } from ".";
import { createBot } from "../../crypto/utils";
import { bootstrapCrossSigningForClient } from "../../../pages/client";

test.use({
    synapseConfig: {
        experimental_features: {
            msc3814_enabled: true,
        },
    },
});

test.describe("Encryption tab with dehydration enabled", () => {
    test.use({ displayName: "Alice" });

    test.describe("when recovery is set up", () => {
        let recoveryKey: GeneratedSecretStorageKey;

        test.beforeEach(async ({ page, homeserver, credentials }) => {
            // The bot bootstraps cross-signing, creates a key backup and sets up a recovery key
            const botCredentials = { ...credentials };
            // @ts-expect-error
            delete botCredentials.accessToken; // use a new login for the bot
            const res = await createBot(page, homeserver, botCredentials);
            recoveryKey = res.recoveryKey;
        });

        test("should show 'Offline device' section, and 'Active'", { tag: "@screenshot" }, async ({ util }) => {
            const dialog = await util.openEncryptionTab();
            const content = util.getEncryptionTabContent();

            // (Given our device is verified)
            await dialog.getByRole("button", { name: "Verify this device" }).click();
            await util.verifyDevice(recoveryKey);

            // Prevent flakiness by scrolling to top of the tab
            await content.getByRole("heading", { name: "Key storage" }).scrollIntoViewIfNeeded();

            // Then we can see the Offline device section and it says 'Active'
            await content
                .getByRole("heading", { name: "Offline device\nActive", exact: true })
                .scrollIntoViewIfNeeded();

            await expect(content).toMatchScreenshot("offline-device-active.png", {
                mask: [content.getByTestId("deviceId"), content.getByTestId("sessionKey")],
            });
        });

        test(
            "should show 'Offline device' section with 'Activate' button if dehydrated device doesn't exist",
            { tag: "@screenshot" },
            async ({ app, util }) => {
                const dialog = await util.openEncryptionTab();

                // (And our device is verified)
                await dialog.getByRole("button", { name: "Verify this device" }).click();
                await util.verifyDevice(recoveryKey);

                // Prevent flakiness by scrolling to top of the tab
                await dialog.getByRole("heading", { name: "Key storage" }).scrollIntoViewIfNeeded();

                // Sanity: we have a dehydrated device
                const content = util.getEncryptionTabContent();
                await content
                    .getByRole("heading", { name: "Offline device\nActive", exact: true })
                    .scrollIntoViewIfNeeded();

                // Delete the dehydrated device
                await app.client.evaluate(async (cli) => {
                    const crypto = cli.getCrypto()!;

                    // @ts-ignore using a private property of crypto
                    crypto.dehydratedDeviceManager.delete();
                });

                // Refresh by closing and re-opening Settings
                await dialog.getByRole("button", { name: "Close" }).click();
                await util.openEncryptionTab();
                const content2 = util.getEncryptionTabContent();

                // Then there should be an activate button under "Offline device"
                await content2.getByRole("button", { name: "Activate", exact: true }).scrollIntoViewIfNeeded();

                // And the Offline device section heading is there, but it does not say "Active"
                await expect(content2.getByRole("heading", { name: "Offline device", exact: true })).toBeVisible();

                await expect(dialog).toMatchScreenshot("offline-device-inactive.png", {
                    mask: [content.getByTestId("deviceId"), content.getByTestId("sessionKey")],
                });

                // Click Activate
                await content2.getByRole("button", { name: "Activate", exact: true }).click();

                // Type in the recovery key and click Activate
                await expect(content2.getByRole("heading", { name: "Enter your recovery key" })).toBeVisible();

                await expect(dialog).toMatchScreenshot("offline-device-activate-enter.png", {
                    mask: [content.getByTestId("deviceId"), content.getByTestId("sessionKey")],
                });

                const input = content2.getByTitle("Enter recovery key");
                await input.fill(recoveryKey.encodedPrivateKey!);
                await content2.getByRole("button", { name: "Activate offline device" }).click();

                // We should see the success screen
                await expect(content2.getByRole("heading", { name: "Your offline device is activated" })).toBeVisible();

                await expect(dialog).toMatchScreenshot("offline-device-activated.png", {
                    mask: [content.getByTestId("deviceId"), content.getByTestId("sessionKey")],
                });

                // Close the dialog
                await content2.getByRole("button", { name: "Done" }).click();

                // There should no longer be an activate button under "Offline device"
                await expect(content2.getByRole("button", { name: "Activate", exact: true })).not.toBeAttached();
            },
        );
    });

    test.describe("with no recovery key", () => {
        test.beforeEach(async ({ page, app, homeserver, credentials, util }) => {
            const clientHandle = await app.client.prepareClient();
            // Reset cross signing in order to have a verified session
            await bootstrapCrossSigningForClient(clientHandle, credentials, true);
        });

        test(
            "should show 'Offline device' section telling you to create a recovery key if you don't have one",
            { tag: "@screenshot" },
            async ({ util }) => {
                // Given key storage is on but we have no recovery key
                const dialog = await util.openEncryptionTab();
                const content = util.getEncryptionTabContent();
                await content.getByRole("switch", { name: "Allow key storage" }).click();

                // Prevent flakiness by scrolling to top of the tab
                await dialog.getByRole("heading", { name: "Key storage" }).scrollIntoViewIfNeeded();

                // Then we can see the Offline device section telling us to create a recovery key
                await content
                    .getByText("Create a recovery key to activate your offline device.")
                    .scrollIntoViewIfNeeded();

                // And the Offline device section heading is there, with no "Active" or "Not available" annotation
                await content.getByRole("heading", { name: "Offline device", exact: true }).scrollIntoViewIfNeeded();

                await expect(content).toMatchScreenshot("offline-device-no-recovery-key.png", {
                    mask: [content.getByTestId("deviceId"), content.getByTestId("sessionKey")],
                });
            },
        );
    });
});
