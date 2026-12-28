/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { describe, expect, it } from "vitest";
import React from "react";
import { render } from "@test-utils";

import {
    IncomingVideoDeclined,
    OutgoingVideoDeclined,
    VideoEnded,
    VoiceEnded,
} from "./DmTombstoneCallTileView.stories";

describe("DmTombstoneCallTileView", () => {
    describe("renders the tile", () => {
        it("IncomingVideoDeclined", () => {
            const { container } = render(<IncomingVideoDeclined.Component />);
            expect(container).toMatchSnapshot();
        });

        it("OutgoingVideoDeclined", () => {
            const { container } = render(<OutgoingVideoDeclined.Component />);
            expect(container).toMatchSnapshot();
        });

        it("VideoEnded", () => {
            const { container } = render(<VideoEnded.Component />);
            expect(container).toMatchSnapshot();
        });

        it("VoiceEnded", () => {
            const { container } = render(<VoiceEnded.Component />);
            expect(container).toMatchSnapshot();
        });
    });
});
