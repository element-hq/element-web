/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { createTestClient, withClientContextRenderOptions } from "test-utils";

import { ActivateOfflineDevicePanelBody } from "./ActivateOfflineDevicePanelBody";
import Modal from "../../../../Modal";
import ErrorDialog from "../../dialogs/ErrorDialog";
import { ErrorText } from "../../elements/ErrorText";

const mockCheckRecoveryKey = vi.hoisted(() => {
    return { validateCurrentRecoveryKey: vi.fn() };
});

vi.mock("./CheckRecoveryKey", () => mockCheckRecoveryKey);

afterEach(() => {
    // Close all dialogs so they don't persist across tests.
    Modal.forceCloseAllModals();
    vi.restoreAllMocks();
});

describe("<ActivateOfflineDevicePanelBody />", () => {
    function renderComponent(client: MatrixClient, onFinish = vi.fn(), onCancelClick = vi.fn()) {
        return render(
            <ActivateOfflineDevicePanelBody onFinish={onFinish} onCancelClick={onCancelClick} />,
            withClientContextRenderOptions(client),
        );
    }

    it("can be cancelled", async () => {
        const client = createTestClient();
        const onCancelClick = vi.fn();
        const user = userEvent.setup();
        const component = renderComponent(client, vi.fn(), onCancelClick);
        const input = component.getByRole("button", { name: "Cancel" });

        await user.click(input);

        expect(onCancelClick).toHaveBeenCalledOnce();
    });

    it("asks the user for their recovery key", async () => {
        const client = createTestClient();
        const component = renderComponent(client);

        expect(component.getByRole("heading", { name: "Enter your recovery key" })).toBeVisible();
        expect(component.getByTitle("Enter recovery key")).toBeVisible();

        expect(component.getByRole("button", { name: "Activate offline device" })).toHaveAttribute(
            "aria-disabled",
            "true",
        );
        expect(component.getByRole("button", { name: "Cancel" })).toBeVisible();
    });

    it("enables the 'Activate offline device' button when the user provides the correct recovery key", async () => {
        const client = createTestClient();
        const component = renderComponent(client);
        const user = userEvent.setup();
        const input = component.getByTitle("Enter recovery key");

        mockCheckRecoveryKey.validateCurrentRecoveryKey.mockResolvedValue(["a", "b", "x"]);
        await user.type(input, "correct recovery key");

        expect(component.getByRole("button", { name: "Activate offline device" })).toHaveAttribute(
            "aria-disabled",
            "false",
        );
    });

    it("disables the 'Activate offline device' button when the user provides an incorrect recovery key", async () => {
        const client = createTestClient();
        const component = renderComponent(client);
        const user = userEvent.setup();
        const input = component.getByTitle("Enter recovery key");

        mockCheckRecoveryKey.validateCurrentRecoveryKey.mockResolvedValue(null);
        await user.type(input, "WRONG");

        expect(component.getByRole("button", { name: "Activate offline device" })).toHaveAttribute(
            "aria-disabled",
            "true",
        );
    });

    it("opens an error dialog if crypto is not set up when the user inputs the recovery key", async () => {
        vi.spyOn(Modal, "createDialog");

        const client = createTestClient();
        client.getCrypto = vi.fn().mockReturnValue(undefined);
        const onFinish = vi.fn();
        const component = renderComponent(client, onFinish, vi.fn());
        const user = userEvent.setup();
        const input = component.getByTitle("Enter recovery key");

        mockCheckRecoveryKey.validateCurrentRecoveryKey.mockResolvedValue(["a", "b", "x"]);
        await user.type(input, "correct recovery key");
        await user.click(component.getByRole("button", { name: "Activate offline device" }));

        await waitFor(() => expect(onFinish).toHaveBeenCalledOnce());
        expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
            title: "Unable to activate offline device: encryption is not set up.",
            description: <ErrorText>null</ErrorText>,
        });
    });

    it("displays success screen after activating the device", async () => {
        const client = createTestClient();
        client.getCrypto()!.isDehydrationSupported = vi.fn().mockResolvedValue(true);
        client.getCrypto()!.startDehydration = vi.fn().mockResolvedValue(undefined);

        const component = renderComponent(client);
        const user = userEvent.setup();
        const input = component.getByTitle("Enter recovery key");

        mockCheckRecoveryKey.validateCurrentRecoveryKey.mockResolvedValue(["a", "b", "x"]);
        await user.type(input, "correct recovery key");

        component.getByRole("button", { name: "Activate offline device" }).click();

        await waitFor(() =>
            expect(component.getByRole("heading", { name: "Your offline device is activated" })).toBeVisible(),
        );

        expect(component.getByRole("button", { name: "Done" })).toBeVisible();
        expect(client.getCrypto()!.startDehydration).toHaveBeenCalledWith({ createNewKey: true, rehydrate: false });
    });

    it("opens an error dialog if activating the device fails", async () => {
        vi.spyOn(Modal, "createDialog");

        const client = createTestClient();
        client.getCrypto()!.isDehydrationSupported = vi.fn().mockResolvedValue(true);
        client.getCrypto()!.startDehydration = vi.fn().mockRejectedValue(new Error("horrible error"));

        const onFinish = vi.fn();
        const component = renderComponent(client, onFinish);
        const user = userEvent.setup();
        const input = component.getByTitle("Enter recovery key");

        mockCheckRecoveryKey.validateCurrentRecoveryKey.mockResolvedValue(["a", "b", "x"]);
        await user.type(input, "correct recovery key");

        component.getByRole("button", { name: "Activate offline device" }).click();

        await waitFor(() => expect(onFinish).toHaveBeenCalledOnce());

        expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
            title: "Failed to set up secret storage",
            description: <ErrorText>Error: horrible error</ErrorText>,
        });
    });
});
