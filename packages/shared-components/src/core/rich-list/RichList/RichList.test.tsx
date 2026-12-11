/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render } from "@test-utils";
import React from "react";
import { describe, it, expect } from "vitest";

import { Default, Empty } from "./RichList.stories";

describe("RichItem", () => {
    it("renders the list", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the list with isEmpty=true", () => {
        const { container } = render(<Empty.Component />);
        expect(container).toMatchSnapshot();
    });
});
