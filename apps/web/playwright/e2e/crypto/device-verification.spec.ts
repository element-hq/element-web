/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import jsQR from "jsqr";
import { assertNoToasts, getToast, rejectToast } from "@element-hq/element-web-playwright-common";

import type { JSHandle, Locator, Page } from "@playwright/test";
import type { VerificationRequest } from "matrix-js-sdk/src/crypto-api";
import { test, expect } from "../../element-web-test";
import {
    awaitVerifier,
    checkDeviceIsConnectedKeyBackup,
    checkDeviceIsCrossSigned,
    createBot,
    doTwoWaySasVerification,
    logIntoElement,
    waitForVerificationRequest,
} from "./utils";
import { type Bot } from "../../pages/bot";
import type { ElementAppPage } from "../../pages/ElementAppPage.ts";

test.describe("Device verification", { tag: "@no-webkit" }, () => {
    let aliceBotClient: Bot;

    /** The backup version that was set up by the bot client. */
    let expectedBackupVersion: string;

    test.beforeEach(async ({ page, homeserver, credentials }) => {
        const res = await createBot(page, homeserver, credentials, true);
        aliceBotClient = res.botClient;
        expectedBackupVersion = res.expectedBackupVersion;
    });

    // Click the "Use another device" button, and have the bot client auto-accept it.
    async function initiateAliceVerificationRequest(page: Page): Promise<JSHandle<VerificationRequest>> {
        // alice bot waits for verification request
        const promiseVerificationRequest = waitForVerificationRequest(aliceBotClient);

        // Click on "Use another device"
        await page.locator(".mx_AuthPage").getByRole("button", { name: "Use another device" }).click();

        // alice bot responds yes to verification request from alice
        return promiseVerificationRequest;
    }

    test(
        "Verify device with SAS during login",
        { tag: "@screenshot" },
        async ({ page, app, credentials, homeserver }) => {
            await logIntoElement(page, credentials);

            // Launch the verification request between alice and the bot
            const verificationRequest = await initiateAliceVerificationRequest(page);

            // Handle emoji SAS verification
            const infoDialog = page.locator(".mx_InfoDialog");
            // the bot chooses to do an emoji verification
            const verifier = await verificationRequest.evaluateHandle((request) =>
                request.startVerification("m.sas.v1"),
            );

            // Handle emoji request and check that emojis are matching
            await doTwoWaySasVerification(page, verifier);

            await infoDialog.getByRole("button", { name: "They match" }).click();
            await expect(page.locator(".mx_E2EIcon")).toMatchScreenshot("device-verified-e2eIcon.png");
            await infoDialog.getByRole("button", { name: "Got it" }).click();

            // Check that our device is now cross-signed
            await checkDeviceIsCrossSigned(app);

            // Check that the current device is connected to key backup
            // For now we don't check that the backup key is in cache because it's a bit flaky,
            // as we need to wait for the secret gossiping to happen.
            await checkDeviceIsConnectedKeyBackup(app, expectedBackupVersion, false);
        },
    );

    // Regression test for https://github.com/element-hq/element-web/issues/29110
    test("No toast after verification, even if the secrets take a while to arrive", async ({ page, credentials }) => {
        // Before we log in, the bot creates an encrypted room, so that we can test the toast behaviour that only happens
        // when we are in an encrypted room.
        await aliceBotClient.createRoom({
            initial_state: [
                {
                    type: "m.room.encryption",
                    state_key: "",
                    content: { algorithm: "m.megolm.v1.aes-sha2" },
                },
            ],
        });

        // In order to simulate a real environment more accurately, we need to slow down the arrival of the
        // `m.secret.send` to-device messages. That's slightly tricky to do directly, so instead we delay the *outgoing*
        // `m.secret.request` messages.
        await page.route("**/_matrix/client/v3/sendToDevice/m.secret.request/**", async (route) => {
            await route.fulfill({ json: {} });
            await new Promise((f) => setTimeout(f, 1000));
            await route.fetch();
        });

        await logIntoElement(page, credentials);

        // Launch the verification request between alice and the bot
        const verificationRequest = await initiateAliceVerificationRequest(page);

        // Handle emoji SAS verification
        const infoDialog = page.locator(".mx_InfoDialog");
        // the bot chooses to do an emoji verification
        const verifier = await verificationRequest.evaluateHandle((request) => request.startVerification("m.sas.v1"));

        // Handle emoji request and check that emojis are matching
        await doTwoWaySasVerification(page, verifier);

        await infoDialog.getByRole("button", { name: "They match" }).click();
        await infoDialog.getByRole("button", { name: "Got it" }).click();

        // There should be no toast (other than the notifications one)
        await rejectToast(page, "Notifications");
        await assertNoToasts(page);

        // There may still be a `/sendToDevice/m.secret.request` in flight, which will later throw an error and cause
        // a *subsequent* test to fail. Tell playwright to ignore any errors resulting from in-flight routes.
        await page.unrouteAll({ behavior: "ignoreErrors" });
    });

    test(
        "Verify device with QR code during login",
        { tag: "@screenshot" },
        async ({ page, app, credentials, homeserver }) => {
            // A mode 0x02 verification: "self-verifying in which the current device does not yet trust the master key"
            await logIntoElement(page, credentials);

            // Launch the verification request between alice and the bot
            const verificationRequest = await initiateAliceVerificationRequest(page);

            const infoDialog = page.locator(".mx_InfoDialog");
            // feed the QR code into the verification request.
            const qrData = await readQrCode(infoDialog);
            await expect(page.locator(".mx_Dialog")).toMatchScreenshot("qr-code.png", {
                mask: [infoDialog.locator("img")],
            });
            const verifier = await verificationRequest.evaluateHandle(
                (request, qrData) => request.scanQRCode(new Uint8ClampedArray(qrData)),
                [...qrData],
            );

            // Confirm that the bot user scanned successfully
            await expect(
                infoDialog.getByText("Confirm that you see a green shield on your other device"),
            ).toBeVisible();
            await expect(page.locator(".mx_Dialog")).toMatchScreenshot("confirm-green-shield.png");
            await infoDialog.getByRole("button", { name: "Yes, I see a green shield" }).click();
            await expect(page.locator(".mx_Dialog")).toMatchScreenshot("got-it.png");
            await infoDialog.getByRole("button", { name: "Got it" }).click();

            // wait for the bot to see we have finished
            await verifier.evaluate((verifier) => verifier.verify());

            // the bot uploads the signatures asynchronously, so wait for our device to trust the bot device
            await expect
                .poll(() =>
                    app.client.evaluate(async (cli, aliceBotCredentials) => {
                        const deviceStatus = await cli
                            .getCrypto()!
                            .getDeviceVerificationStatus(aliceBotCredentials!.userId, aliceBotCredentials!.deviceId);
                        return deviceStatus?.isVerified() ?? false;
                    }, aliceBotClient.credentials),
                )
                .toBe(true);

            // Check that our device is now cross-signed
            await checkDeviceIsCrossSigned(app);

            // The bot also sends us the backup key once verification is done, so wait for it to arrive
            await expect
                .poll(() =>
                    app.client.evaluate(async (cli) => Boolean(await cli.getCrypto()!.getSessionBackupPrivateKey())),
                )
                .toBe(true);

            // Check that the current device is connected to key backup
            await checkDeviceIsConnectedKeyBackup(app, expectedBackupVersion, true);
        },
    );

    test(
        "Verify device with Security Phrase during login",
        { tag: "@screenshot" },
        async ({ page, app, credentials, homeserver }) => {
            await logIntoElement(page, credentials);
            await enterRecoveryKeyAndCheckVerified(page, app, "new passphrase", true);
        },
    );

    test("Verify device with Recovery Key during login", async ({ page, app, credentials, homeserver }) => {
        const recoveryKey = (await aliceBotClient.getRecoveryKey()).encodedPrivateKey!;

        await logIntoElement(page, credentials);
        await enterRecoveryKeyAndCheckVerified(page, app, recoveryKey);
    });

    test.describe("With force_verification off", () => {
        // These tests skip verification at login so it can verify from settings instead,
        // so opt out of the (now default) forced verification.
        test.use({ config: { force_verification: false } });

        test("Verify device with Recovery Key from settings", async ({ page, app, credentials }) => {
            const recoveryKey = (await aliceBotClient.getRecoveryKey()).encodedPrivateKey!;

            await logIntoElement(page, credentials);

            /* Dismiss "Verify this device" */
            const authPage = page.locator(".mx_AuthPage");
            await authPage.getByRole("button", { name: "Skip verification for now" }).click();
            await authPage.getByRole("button", { name: "I'll verify later" }).click();
            await page.waitForSelector(".mx_MatrixChat");

            const settings = await app.settings.openUserSettings("Encryption");
            await settings.getByRole("button", { name: "Verify this device" }).click();
            await enterRecoveryKeyAndCheckVerified(page, app, recoveryKey);
        });

        test("After cancelling verify with another device, I can try again #29882", async ({
            page,
            app,
            credentials,
        }) => {
            // Regression test for https://github.com/element-hq/element-web/issues/29882

            // Log in without verifying
            await logIntoElement(page, credentials);
            const authPage = page.locator(".mx_AuthPage");
            await authPage.getByRole("button", { name: "Skip verification for now" }).click();
            await authPage.getByRole("button", { name: "I'll verify later" }).click();
            await page.waitForSelector(".mx_MatrixChat");

            // Start to verify with "Use another device" but cancel
            const settings = await app.settings.openUserSettings("Encryption");
            await settings.getByRole("button", { name: "Verify this device" }).click();
            await page.getByRole("button", { name: "Use another device" }).click();
            await page.locator("#mx_Dialog_Container").getByRole("button", { name: "Close dialog" }).click();

            // Start again
            await settings.getByRole("button", { name: "Verify this device" }).click();

            // We should be offered to use another device again.
            // (In the bug, we were immediately told that verification has been cancelled.)
            await expect(page.getByRole("button", { name: "Use another device" })).toBeVisible();
        });

        test("Handle incoming verification request with SAS", async ({ page, credentials, homeserver, app }) => {
            /* Log in but don't verify the device */
            await logIntoElement(page, credentials);
            const authPage = page.locator(".mx_AuthPage");
            await authPage.getByRole("button", { name: "Skip verification for now" }).click();
            await authPage.getByRole("button", { name: "I'll verify later" }).click();

            await page.waitForSelector(".mx_MatrixChat");
            const elementDeviceId = await page.evaluate(() => window.mxMatrixClientPeg.get().getDeviceId()!);

            /* Create an encrypted room so the "Verify this device" toast appears */
            await app.client.createRoom({
                initial_state: [
                    {
                        type: "m.room.encryption",
                        state_key: "",
                        content: { algorithm: "m.megolm.v1.aes-sha2" },
                    },
                ],
            });

            /* Now initiate a verification request from the *bot* device. */
            const botVerificationRequest = await aliceBotClient.evaluateHandle(
                async (client, { userId, deviceId }) => {
                    return client.getCrypto()!.requestDeviceVerification(userId, deviceId);
                },
                { userId: credentials.userId, deviceId: elementDeviceId },
            );

            /* Check the toast for the incoming request */
            const toast = await getToast(page, "Verification requested");
            // it should contain the device ID of the requesting device
            await expect(toast.getByText(`${aliceBotClient.credentials!.deviceId} from `)).toBeVisible();
            // Accept
            await toast.getByRole("button", { name: "Start verification" }).click();

            /* Click 'Start' to start SAS verification */
            await page.getByRole("button", { name: "Start" }).click();

            /* on the bot side, wait for the verifier to exist ... */
            const verifier = await awaitVerifier(botVerificationRequest);
            // ... confirm ...
            void botVerificationRequest.evaluate((verificationRequest) => verificationRequest.verifier!.verify());
            // ... and then check the emoji match
            await doTwoWaySasVerification(page, verifier);

            /* And we're all done! */
            const infoDialog = page.locator(".mx_InfoDialog");
            await infoDialog.getByRole("button", { name: "They match" }).click();
            await expect(infoDialog.getByText("Device verified")).toBeVisible();
            await infoDialog.getByRole("button", { name: "Got it" }).click();
        });
    });

    /** Helper for the three tests above which verify by recovery key */
    async function enterRecoveryKeyAndCheckVerified(
        page: Page,
        app: ElementAppPage,
        recoveryKey: string,
        screenshot = false,
    ) {
        await page.getByRole("button", { name: "Use recovery key" }).click();

        // Enter the recovery key
        const dialog = page.locator(".mx_Dialog");
        // We use `pressSequentially` here to make sure that the FocusLock isn't causing us any problems
        // (cf https://github.com/element-hq/element-web/issues/30089)
        await dialog.getByTitle("Recovery key").pressSequentially(recoveryKey);
        if (screenshot) {
            await expect(page.locator(".mx_Dialog").filter({ hasText: "Enter your recovery key" })).toMatchScreenshot(
                "recovery-key.png",
            );
        }
        await dialog.getByRole("button", { name: "Continue", disabled: false }).click();
        await page.getByRole("button", { name: "Done" }).click();

        // Check that our device is now cross-signed
        await checkDeviceIsCrossSigned(app);

        // Check that the current device is connected to key backup
        // The backup decryption key should be in cache also, as we got it directly from the 4S
        await checkDeviceIsConnectedKeyBackup(app, expectedBackupVersion, true);
    }
});

/** Extract the qrcode out of an on-screen html element */
async function readQrCode(base: Locator) {
    const qrCode = base.locator('[alt="QR Code"]');
    const imageData = await qrCode.evaluate<
        {
            colorSpace: PredefinedColorSpace;
            width: number;
            height: number;
            buffer: number[];
        },
        void,
        HTMLImageElement
    >(async (img) => {
        // draw the image on a canvas
        const myCanvas = new OffscreenCanvas(img.width, img.height);
        const ctx = myCanvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0);

        // read the image data
        const imageData = ctx.getImageData(0, 0, myCanvas.width, myCanvas.height);
        return {
            colorSpace: imageData.colorSpace,
            width: imageData.width,
            height: imageData.height,
            buffer: [...new Uint8ClampedArray(imageData.data.buffer)],
        };
    });

    // now we can decode the QR code.
    const result = jsQR(new Uint8ClampedArray(imageData.buffer), imageData.width, imageData.height);
    return new Uint8Array(result!.binaryData);
}
