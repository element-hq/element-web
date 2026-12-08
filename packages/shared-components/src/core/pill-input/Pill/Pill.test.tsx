/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render } from "@test-utils";
import React from "react";
import { describe, it, expect } from "vitest";

import { Default, WithoutCloseButton } from "./Pill.stories";

describe("Pill", () => {
    it("renders the pill", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the pill without close button", () => {
        const { container } = render(<WithoutCloseButton.Component />);
        expect(container).toMatchSnapshot();
    });
});
