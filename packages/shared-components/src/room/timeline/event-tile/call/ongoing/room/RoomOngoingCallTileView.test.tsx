/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { describe, expect, it } from "vitest";
import React from "react";
import { render } from "@test-utils";

import { RoomCallIgnored, RoomCallJoined, RoomCallWithoutOtherParticipants } from "./RoomOngoingCallTileView.stories";

describe("RoomOngoingCallTileView", () => {
    describe("renders the tile", () => {
        it("RoomCallIgnored", () => {
            const { container } = render(<RoomCallIgnored.Component />);
            expect(container).toMatchSnapshot();
        });

        it("RoomCallJoined", () => {
            const { container } = render(<RoomCallJoined.Component />);
            expect(container).toMatchSnapshot();
        });

        it("RoomCallWithoutOtherParticipants", () => {
            const { container } = render(<RoomCallWithoutOtherParticipants.Component />);
            expect(container).toMatchSnapshot();
        });
    });
});
