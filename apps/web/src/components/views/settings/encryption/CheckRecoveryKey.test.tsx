/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "test-utils-rtl";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { deriveRecoveryKeyFromPassphrase, encodeRecoveryKey } from "matrix-js-sdk/src/crypto-api";
import userEvent from "@testing-library/user-event";
import { createTestClient, withClientContextRenderOptions } from "test-utils";

import { CheckRecoveryKey, validateCurrentRecoveryKey } from "./CheckRecoveryKey";
import Modal from "../../../../Modal";
import ErrorDialog from "../../dialogs/ErrorDialog";

describe("<CheckRecoveryKey />", () => {
    const decodedRecoveryKey = new Uint8Array(32);
    const recoveryKey = encodeRecoveryKey(decodedRecoveryKey)!;
    const keyCheck = { iv: "iv", mac: "mac" };
    const keyId = "keyId";

    let matrixClient: MatrixClient;

    beforeEach(() => {
        matrixClient = createTestClient();
        Object.assign(matrixClient.secretStorage, {
            getKey: vi.fn().mockResolvedValue([keyId, keyCheck]),
            checkKey: vi.fn().mockResolvedValue(true),
        });
    });

    function renderComponent(onFinish = vi.fn(), onCancelClick = vi.fn()) {
        return render(
            <CheckRecoveryKey onFinish={onFinish} onCancelClick={onCancelClick} />,
            withClientContextRenderOptions(matrixClient),
        );
    }

    it("should ask for the recovery key", () => {
        const { asFragment } = renderComponent();
        expect(screen.getByText("Check your recovery key")).toBeInTheDocument();
        expect(asFragment()).toMatchSnapshot();
    });

    it("should finish when the recovery key is correct", async () => {
        const onFinish = vi.fn();
        renderComponent(onFinish);

        await userEvent.type(screen.getByTitle("Enter recovery key"), recoveryKey);
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await waitFor(() => expect(onFinish).toHaveBeenCalled());
        expect(matrixClient.secretStorage.checkKey).toHaveBeenCalled();
    });

    it("should show an error when the recovery key does not match", async () => {
        vi.mocked(matrixClient.secretStorage.checkKey).mockResolvedValue(false);
        const onFinish = vi.fn();
        renderComponent(onFinish);

        await userEvent.type(screen.getByTitle("Enter recovery key"), recoveryKey);
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await expect(screen.findByText("Incorrect recovery key")).resolves.toBeInTheDocument();
        expect(onFinish).not.toHaveBeenCalled();
    });

    it("should show an error when the recovery key is malformed", async () => {
        const onFinish = vi.fn();
        renderComponent(onFinish);

        await userEvent.type(screen.getByTitle("Enter recovery key"), "not a recovery key");
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await expect(screen.findByText("Incorrect recovery key")).resolves.toBeInTheDocument();
        expect(onFinish).not.toHaveBeenCalled();
    });

    it("should accept the passphrase if the key was set up with one", async () => {
        // Note: even though we provide `bits` here, the implementation ignores it.
        const passphrase = { algorithm: "m.pbkdf2", salt: "salt", iterations: 1, bits: 128 };
        vi.mocked(matrixClient.secretStorage.getKey).mockResolvedValue(["keyId", { ...keyCheck, passphrase }] as any);
        const onFinish = vi.fn();
        renderComponent(onFinish);

        await userEvent.type(screen.getByTitle("Enter recovery key"), "my passphrase");
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await waitFor(() => expect(onFinish).toHaveBeenCalled());
        expect(matrixClient.secretStorage.checkKey).toHaveBeenCalledWith(
            await deriveRecoveryKeyFromPassphrase("my passphrase", "salt", 1),
            { ...keyCheck, passphrase },
        );
    });

    it("should show an error dialog if there is no key to check against", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined);
        vi.mocked(matrixClient.secretStorage.getKey).mockResolvedValue(null);
        vi.spyOn(Modal, "createDialog");
        const onFinish = vi.fn();
        renderComponent(onFinish);

        await userEvent.type(screen.getByTitle("Enter recovery key"), recoveryKey);
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await waitFor(() =>
            expect(Modal.createDialog).toHaveBeenCalledWith(
                ErrorDialog,
                expect.objectContaining({
                    title: "Failed to check the recovery key",
                }),
            ),
        );
        expect(onFinish).not.toHaveBeenCalled();
        // The key was not checked, so it must not be marked as incorrect
        expect(screen.queryByText("Incorrect recovery key")).not.toBeInTheDocument();
        // Dismiss the error dialog, as it would block dialogs in later tests
        await userEvent.click(screen.getByRole("button", { name: "OK" }));
    });

    it("should show an error dialog if checking the key fails", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined);
        vi.mocked(matrixClient.secretStorage.checkKey).mockRejectedValue(new Error("Unknown algorithm"));
        vi.spyOn(Modal, "createDialog");
        const onFinish = vi.fn();
        renderComponent(onFinish);

        await userEvent.type(screen.getByTitle("Enter recovery key"), recoveryKey);
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await waitFor(() =>
            expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
                title: "Failed to check the recovery key",
            }),
        );
        expect(onFinish).not.toHaveBeenCalled();
        // The key may well be right, so it must not be marked as incorrect
        expect(screen.queryByText("Incorrect recovery key")).not.toBeInTheDocument();
        // Dismiss the error dialog, as it would block dialogs in later tests
        await userEvent.click(screen.getByRole("button", { name: "OK" }));
    });

    it("should show an error dialog if the key cannot be checked", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined);
        vi.mocked(matrixClient.secretStorage.getKey).mockRejectedValue(new Error("offline"));
        vi.spyOn(Modal, "createDialog");
        const onFinish = vi.fn();
        renderComponent(onFinish);

        await userEvent.type(screen.getByTitle("Enter recovery key"), recoveryKey);
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await waitFor(() =>
            expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
                title: "Failed to check the recovery key",
            }),
        );
        await userEvent.click(screen.getByRole("button", { name: "OK" }));
        expect(onFinish).not.toHaveBeenCalled();
        // The key is not marked as incorrect and can be submitted again
        expect(screen.queryByText("Incorrect recovery key")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Continue" })).not.toHaveAttribute("aria-disabled", "true");
    });

    it("should accept any key when the key description has no MAC", async () => {
        // Per the spec, a description with no MAC matches any key, so `checkKey` resolves true
        vi.mocked(matrixClient.secretStorage.getKey).mockResolvedValue(["keyId", {}] as any);
        const onFinish = vi.fn();
        renderComponent(onFinish);

        await userEvent.type(screen.getByTitle("Enter recovery key"), recoveryKey);
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await waitFor(() => expect(onFinish).toHaveBeenCalled());
    });

    it("should go back", async () => {
        const onCancelClick = vi.fn();
        renderComponent(vi.fn(), onCancelClick);

        await userEvent.click(screen.getByRole("button", { name: "Go back" }));
        expect(onCancelClick).toHaveBeenCalled();
    });

    describe("validateCurrentRecoveryKey", () => {
        it("should return null if the supplied input is not a well-formed recovery key", async () => {
            // Given we always say "yes" when asked to check a key

            // When we ask about this key with an invalid format
            const answer = await validateCurrentRecoveryKey(matrixClient, "notakey");

            // Then we didn't even get to ask checkKey - it is not well-formed,
            // so the answer is null
            expect(answer).toBeNull();
        });

        it("should return null if the supplied input does not match the passphrase", async () => {
            // Given we are expecting a passphrase
            const passphrase = { algorithm: "m.pbkdf2", salt: "salt", iterations: 1, bits: 128 };
            vi.mocked(matrixClient.secretStorage.getKey).mockResolvedValue([
                "keyId",
                { ...keyCheck, passphrase },
            ] as any);

            // And we answer "no" when asked to check a key
            vi.mocked(matrixClient.secretStorage.checkKey).mockResolvedValue(false);

            // When we ask to validate a passphrase
            const answer = await validateCurrentRecoveryKey(matrixClient, "my passphrase");

            // Then, even though we constructed a well-formed key from the
            // passphrase, we return null because checkKey failed.
            expect(answer).toBeNull();
        });

        it("should return info if the supplied input is the existing recovery key", async () => {
            // Given we always say yes when asked to check a key

            // When we provide a well-formed key
            const answer = await validateCurrentRecoveryKey(matrixClient, recoveryKey);

            // Then we return the key information
            expect(answer).not.toBeNull();
            expect(answer![0]).toEqual(keyId);
            expect(answer![1]).toEqual(keyCheck);
            expect(answer![2]).toEqual(decodedRecoveryKey);
        });

        it("should return info if the supplied input is the existing passphrase", async () => {
            // Given we are expecting a passphrase, and checkKey is hard-coded
            // to say "yes"
            const passphrase = { algorithm: "m.pbkdf2", salt: "salt", iterations: 1, bits: 128 };
            const passphraseKeyCheck = { ...keyCheck, passphrase };
            vi.mocked(matrixClient.secretStorage.getKey).mockResolvedValue(["keyId", passphraseKeyCheck] as any);

            // When we ask about a passphrase
            const answer = await validateCurrentRecoveryKey(matrixClient, "my passphrase");

            // Then we get back the information about the key
            expect(answer).not.toBeNull();
            expect(answer![0]).toEqual(keyId);
            expect(answer![1]).toEqual(passphraseKeyCheck);

            // And the returned key is the transformed passphrase, not our
            // normal had-coded recoveryKey
            expect(answer![2]).toHaveLength(32);
            expect(answer![2]).not.toEqual(decodedRecoveryKey);
        });

        it("should return info if the supplied input is a key, even when we expect a passphrase", async () => {
            // Given we are expecting a passphrase, and checkKey is hard-coded
            // to say "yes"
            const passphrase = { algorithm: "m.pbkdf2", salt: "salt", iterations: 1, bits: 128 };
            const passphraseKeyCheck = { ...keyCheck, passphrase };
            vi.mocked(matrixClient.secretStorage.getKey).mockResolvedValue(["keyId", passphraseKeyCheck] as any);

            // When we ask about a key (not a passphrase)
            const answer = await validateCurrentRecoveryKey(matrixClient, recoveryKey);

            // Then we get back the information about the key
            expect(answer).not.toBeNull();
            expect(answer![0]).toEqual(keyId);
            expect(answer![1]).toEqual(passphraseKeyCheck);

            // And the returned key is indeed the expected recovery key. We did
            // not treat it like a passphrase and transform it.
            expect(answer![2]).toEqual(decodedRecoveryKey);
        });
    });
});
