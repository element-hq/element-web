/*
 * Copyright (c) 2025 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render } from "@test-utils";
import userEvent from "@testing-library/user-event";
import { describe, it, vi, expect } from "vitest";

import {
    WithConnectionLost,
    WithConsentLink,
    WithResourceLimit,
    WithUnsentMessages,
    WithLocalRoomRetry,
} from "./RoomStatusBarView.stories.tsx";

describe("RoomStatusBarView", () => {
    it("renders connection lost", () => {
        const { container } = render(<WithConnectionLost.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders resource limit error", () => {
        const { container } = render(<WithResourceLimit.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders consent link", () => {
        const { container, getByRole } = render(<WithConsentLink.Component />);
        expect(container).toMatchSnapshot();

        const button = getByRole("link");
        expect(button.getAttribute("href")).toEqual("#example");
    });
    it("renders unsent messages", async () => {
        const { container } = render(
            <WithUnsentMessages.Component onDeleteAllClick={vi.fn()} onRetryRoomCreationClick={vi.fn()} />,
        );
        expect(container).toMatchSnapshot();
    });
    it("renders unsent messages and deletes all", async () => {
        const onDeleteAllClick = vi.fn();
        const { container, getByRole } = render(<WithUnsentMessages.Component onDeleteAllClick={onDeleteAllClick} />);
        expect(container).toMatchSnapshot();

        const button = getByRole("button", { name: "Delete all" });
        await userEvent.click(button);
        expect(onDeleteAllClick).toHaveBeenCalled();
    });
    it("renders unsent messages and resends all", async () => {
        const onResendAllClick = vi.fn();
        const { container, getByRole } = render(<WithUnsentMessages.Component onResendAllClick={onResendAllClick} />);
        expect(container).toMatchSnapshot();

        const button = getByRole("button", { name: "Retry all" });
        await userEvent.click(button);
        expect(onResendAllClick).toHaveBeenCalled();
    });
    it("renders local room error", async () => {
        const onRetryRoomCreationClick = vi.fn();
        const { container, getByRole } = render(
            <WithLocalRoomRetry.Component onRetryRoomCreationClick={onRetryRoomCreationClick} />,
        );
        expect(container).toMatchSnapshot();

        const button = getByRole("button", { name: "Retry" });
        await userEvent.click(button);
        expect(onRetryRoomCreationClick).toHaveBeenCalled();
    });
});
