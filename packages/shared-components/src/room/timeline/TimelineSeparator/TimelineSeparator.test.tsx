/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render } from "@test-utils";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Default, WithHtmlChild, WithoutChildren, WithDateEvent, WithLateEvent } from "./TimelineSeparator.stories.tsx";

describe("TimelineSeparator", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("Snapshot tests", () => {
        it("renders the timeline separator in default state", () => {
            const { container } = render(<Default.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders the timeline separator with HTML child", () => {
            const { container } = render(<WithHtmlChild.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders the timeline separator with date event", () => {
            const { container } = render(<WithDateEvent.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders the timeline separator with late event", () => {
            const { container } = render(<WithLateEvent.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders the timeline separator without children", () => {
            const { container } = render(<WithoutChildren.Component />);
            expect(container).toMatchSnapshot();
        });
    });
});
