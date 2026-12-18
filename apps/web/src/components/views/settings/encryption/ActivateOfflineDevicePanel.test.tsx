/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { createTestClient, withClientContextRenderOptions } from "test-utils";

import { ActivateOfflineDevicePanel } from "./ActivateOfflineDevicePanel";

const mockCheckRecoveryKey = vi.hoisted(() => {
    return { validateCurrentRecoveryKey: vi.fn() };
});

vi.mock("./CheckRecoveryKey", () => mockCheckRecoveryKey);

afterEach(() => {
    vi.restoreAllMocks();
});

describe("<ActivateOfflineDevicePanel />", () => {
    function renderComponent(client: MatrixClient, onFinish = vi.fn(), onCancelClick = vi.fn()) {
        return render(
            <ActivateOfflineDevicePanel onFinish={onFinish} onCancelClick={onCancelClick} />,
            withClientContextRenderOptions(client),
        );
    }

    it("can be cancelled by clicking on the back breadcrumb", async () => {
        const client = createTestClient();
        const onCancelClick = vi.fn();
        const user = userEvent.setup();
        const component = renderComponent(client, vi.fn(), onCancelClick);
        const input = component.getByRole("button", { name: "Back" });

        await user.click(input);

        expect(onCancelClick).toHaveBeenCalledOnce();
    });
});
