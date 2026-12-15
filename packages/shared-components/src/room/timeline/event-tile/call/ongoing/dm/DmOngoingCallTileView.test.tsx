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
    IncomingVideoCall,
    IncomingVoiceCall,
    OutgoingVideoCall,
    OutgoingVoiceCall,
    VideoCallInProgress,
    VoiceCallInProgress,
} from "./DmOngoingCallTileView.stories";

describe("DmOngoingCallTileView", () => {
    describe("renders the tile", () => {
        it("IncomingVideoCall", () => {
            const { container } = render(<IncomingVideoCall.Component />);
            expect(container).toMatchSnapshot();
        });

        it("IncomingVoiceCall", () => {
            const { container } = render(<IncomingVoiceCall.Component />);
            expect(container).toMatchSnapshot();
        });

        it("OutgoingVideoCall", () => {
            const { container } = render(<OutgoingVideoCall.Component />);
            expect(container).toMatchSnapshot();
        });

        it("OutgoingVoiceCall", () => {
            const { container } = render(<OutgoingVoiceCall.Component />);
            expect(container).toMatchSnapshot();
        });

        it("VoiceCallInProgress", () => {
            const { container } = render(<VoiceCallInProgress.Component />);
            expect(container).toMatchSnapshot();
        });

        it("VideoCallInProgress", () => {
            const { container } = render(<VideoCallInProgress.Component />);
            expect(container).toMatchSnapshot();
        });
    });
});
