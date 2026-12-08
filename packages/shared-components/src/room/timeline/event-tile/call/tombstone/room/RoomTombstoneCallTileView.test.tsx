/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { describe, expect, it } from "vitest";
import React from "react";
import { render } from "@test-utils";

import { Default } from "./RoomTombstoneCallTileView.stories";

describe("RoomTombstoneCallTileView", () => {
    it("renders the tile", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });
});
