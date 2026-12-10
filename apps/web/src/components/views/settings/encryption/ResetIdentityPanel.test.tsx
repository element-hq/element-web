/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import React, { act } from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { sleep } from "matrix-js-sdk/src/utils";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { createTestClient, withClientContextRenderOptions } from "test-utils";

import { ResetIdentityPanel } from "./ResetIdentityPanel";

describe("<ResetIdentityPanel />", () => {
    let matrixClient: MatrixClient;

    beforeEach(() => {
        matrixClient = createTestClient();
    });

    it("should reset the encryption when the continue button is clicked", async () => {
        const user = userEvent.setup();

        const onReset = vi.fn();
        const { asFragment } = render(
            <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={vi.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );
        expect(asFragment()).toMatchSnapshot();

        // We need to pause the reset so that we can check that it's providing
        // feedback to the user that something is happening.
        const { promise: resetEncryptionPromise, resolve: resolveResetEncryption } = Promise.withResolvers<void>();
        vi.spyOn(matrixClient.getCrypto()!, "resetEncryption").mockReturnValue(resetEncryptionPromise);

        const continueButton = screen.getByRole("button", { name: "Continue" });
        await user.click(continueButton);
        expect(asFragment()).toMatchSnapshot();
        resolveResetEncryption!();
        await sleep(0);

        expect(matrixClient.getCrypto()!.resetEncryption).toHaveBeenCalled();
        expect(onReset).toHaveBeenCalled();
    });

    it("should display the 'forgot recovery key' variant correctly", async () => {
        const onReset = vi.fn();
        const { asFragment } = render(
            <ResetIdentityPanel variant="forgot" onReset={onReset} onCancelClick={vi.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );
        expect(asFragment()).toMatchSnapshot();
    });

    it("should display the 'sync failed' variant correctly", async () => {
        const onReset = vi.fn();
        const { asFragment } = render(
            <ResetIdentityPanel variant="sync_failed" onReset={onReset} onCancelClick={vi.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );
        expect(asFragment()).toMatchSnapshot();
    });

    it("should show an error dialog if resetEncryption fails", async () => {
        const user = userEvent.setup();
        vi.spyOn(console, "error").mockReturnValue(undefined);

        const onReset = vi.fn();
        const rendered = render(
            <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={vi.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );

        const resetEncryptionPromise = Promise.withResolvers<void>();
        vi.spyOn(matrixClient.getCrypto()!, "resetEncryption").mockReturnValue(resetEncryptionPromise.promise);

        const continueButton = rendered.getByRole("button", { name: "Continue" });
        await user.click(continueButton);

        // Before the failure, the panel should include a spinner
        await expect(rendered.findByText("Reset in progress...")).resolves.toBeVisible();

        // Once the reset fails, an error dialog should appear
        await act(async () => {
            resetEncryptionPromise.reject(new Error("fail"));
        });
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent("Error when resetting encryption");
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining("Error when resetting encryption"),
            expect.anything(),
        );

        // ... and the spinner should disappear. The Continue button should be enabled again.
        expect(rendered.queryByText("Reset in progress...")).not.toBeInTheDocument();
        expect(rendered.getByRole("button", { name: "Continue" })).toBeEnabled();

        // The reset callback should not have been called
        expect(onReset).not.toHaveBeenCalled();

        // Dismiss the error dialog to prevent it bleeding into other tests
        await user.click(screen.getByRole("button", { name: "OK" }));
    });
});
