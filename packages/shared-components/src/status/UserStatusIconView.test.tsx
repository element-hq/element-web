/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { describe, expect, it } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@test-utils";

import { Default, NoStatus } from "./UserStatusIconView.stories";

describe("UserStatusIconView", () => {
    it("renders nothing when the user has no status", () => {
        const { container } = render(<NoStatus.Component />);
        expect(container).toBeEmptyDOMElement();
    });

    it("renders the status emoji", () => {
        render(<Default.Component />);
        expect(screen.getByText("🐎")).toBeInTheDocument();
    });

    it("shows the status text in a tooltip on hover", async () => {
        render(<Default.Component />);

        await userEvent.hover(screen.getByText("🐎"));
        await waitFor(() => {
            expect(screen.getByRole("tooltip")).toHaveTextContent("on a horse");
        });
    });
});
