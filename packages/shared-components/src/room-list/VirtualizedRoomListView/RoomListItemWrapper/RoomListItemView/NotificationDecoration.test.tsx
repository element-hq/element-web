/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render } from "@test-utils";
import { describe, it, expect } from "vitest";

import {
    NoNotification,
    UnsentMessage,
    VideoCall,
    VoiceCall,
    Invited,
    Mention,
    MentionWithCount,
    NotificationWithCount,
    ActivityIndicator,
    Muted,
} from "./NotificationDecoration.stories";

describe("<NotificationDecoration />", () => {
    describe("snapshots", () => {
        it("renders NoNotification story", () => {
            const { container } = render(<NoNotification.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders UnsentMessage story", () => {
            const { container } = render(<UnsentMessage.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders VideoCall story", () => {
            const { container } = render(<VideoCall.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders VoiceCall story", () => {
            const { container } = render(<VoiceCall.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders Invited story", () => {
            const { container } = render(<Invited.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders Mention story", () => {
            const { container } = render(<Mention.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders MentionWithCount story", () => {
            const { container } = render(<MentionWithCount.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders NotificationWithCount story", () => {
            const { container } = render(<NotificationWithCount.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders ActivityIndicator story", () => {
            const { container } = render(<ActivityIndicator.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders Muted story", () => {
            const { container } = render(<Muted.Component />);
            expect(container).toMatchSnapshot();
        });
    });
});
