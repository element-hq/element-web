/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render } from "@test-utils";
import React from "react";
import { describe, it, expect } from "vitest";

import { Default, LotOfSeconds, SingleDigitMinutes } from "./Clock.stories.tsx";

describe("Clock", () => {
    it("renders the clock", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the clock with a lot of seconds", () => {
        const { container } = render(<LotOfSeconds.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the clock with single digit minute", () => {
        const { container } = render(<SingleDigitMinutes.Component />);
        expect(container).toMatchSnapshot();
    });
});
