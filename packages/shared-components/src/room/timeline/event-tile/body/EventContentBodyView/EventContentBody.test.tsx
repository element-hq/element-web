/*
 Copyright 2026 Element Creations Ltd.

 SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 Please see LICENSE files in the repository root for full details.
 */

import { render, screen } from "@test-utils";
import React from "react";
import { describe, it, expect } from "vitest";

import { PlainText, BigEmoji, HtmlContent, CodeBlock, AsSpan, WithHighlight } from "./EventContentBody.stories";

describe("EventContentBodyView", () => {
    it("renders plain text correctly", () => {
        const { container } = render(<PlainText.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders big emoji correctly", () => {
        const { container } = render(<BigEmoji.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders HTML content correctly", () => {
        const { container } = render(<HtmlContent.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders code block correctly", () => {
        const { container } = render(<CodeBlock.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders as span when specified", () => {
        const { container } = render(<AsSpan.Component />);
        expect(container).toMatchSnapshot();
        expect(container.querySelector("span")).toBeInTheDocument();
    });

    it("renders highlighted content correctly", () => {
        const { container } = render(<WithHighlight.Component />);
        expect(container).toMatchSnapshot();
    });

    it("displays expected text content", () => {
        render(<PlainText.Component />);
        expect(screen.getByText("Hello, this is a plain text message.")).toBeInTheDocument();
    });
});
