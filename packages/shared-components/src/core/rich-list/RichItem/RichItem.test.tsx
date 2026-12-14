/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render } from "@test-utils";
import React from "react";
import { describe, it, vi, beforeAll, expect } from "vitest";

import { Default, Selected, WithoutTimestamp } from "./RichItem.stories";

describe("RichItem", () => {
    beforeAll(() => {
        vi.useFakeTimers().setSystemTime(new Date("2025-08-01T12:00:00Z"));
    });

    it("renders the item in default state", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the item in selected state", () => {
        const { container } = render(<Selected.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the item without timestamp", () => {
        const { container } = render(<WithoutTimestamp.Component />);
        expect(container).toMatchSnapshot();
    });
});
