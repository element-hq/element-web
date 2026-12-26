/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render } from "@test-utils";
import { describe, it, expect } from "vitest";

import { Default } from "./RoomListSectionHeaderDragOverlayView.stories";

describe("<RoomListSectionHeaderDragOverlayView /> stories", () => {
    it("renders Default story", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });
});
