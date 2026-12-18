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

const mockCheckRecoveryKey = vi.hoisted(() => {
    return { validateCurrentRecoveryKey: vi.fn() };
});

vi.mock("./CheckRecoveryKey", () => mockCheckRecoveryKey);

afterEach(() => {
    vi.restoreAllMocks();
});

describe("<ActivateOfflineDevicePanelBody />", () => {
    function renderComponent(client: MatrixClient, onFinish = vi.fn(), onCancelClick = vi.fn()) {
        return render(
            <ActivateOfflineDevicePanelBody onFinish={onFinish} onCancelClick={onCancelClick} />,
            withClientContextRenderOptions(client),
        );
    }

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

    it("displays success screen after activating the device", async () => {
        const client = createTestClient();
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
    });
});
