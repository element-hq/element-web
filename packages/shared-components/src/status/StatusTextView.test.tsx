/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@test-utils";

import { Default } from "./StatusTextView.stories";

describe("StatusTextView", () => {
    it("should display the status text and emoji", () => {
        render(<Default.Component />);
        expect(screen.getByText("Flamboyant")).toBeInTheDocument();
        expect(screen.getByText("🦩")).toBeInTheDocument();
    });
});
