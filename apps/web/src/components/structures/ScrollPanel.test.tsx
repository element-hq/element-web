/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "test-utils-rtl";

import ScrollPanel from "./ScrollPanel";

describe("ScrollPanel", () => {
    describe("scrollIntoView", () => {
        it("saves the new scroll position without waiting for the scroll event", () => {
            const ref = createRef<ScrollPanel>();
            const { container } = render(
                <ScrollPanel ref={ref} stickyBottom={true}>
                    <li data-scroll-tokens="$message">Message</li>
                </ScrollPanel>,
            );
            // The panel starts at the bottom, as happy-dom doesn't lay out.
            expect(ref.current!.getScrollState().stuckAtBottom).toBe(true);

            // Scrolling to the message moves the panel up from the bottom.
            const scrollNode = container.querySelector<HTMLElement>(".mx_ScrollPanel")!;
            Object.defineProperties(scrollNode, {
                scrollHeight: { value: 1000 },
                clientHeight: { value: 200 },
            });
            const message = screen.getByText("Message");
            message.scrollIntoView = vi.fn(() => {
                scrollNode.scrollTop = 0;
            });

            ref.current!.scrollIntoView(message);

            expect(message.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
            expect(ref.current!.getScrollState()).toMatchObject({
                stuckAtBottom: false,
                trackedScrollToken: "$message",
            });
        });
    });
});
