/*
 * Copyright (c) 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render } from "@test-utils";
import userEvent from "@testing-library/user-event";
import { describe, it, vi, expect } from "vitest";
import { getByTestId } from "storybook/test";

import { Default } from "./WidgetPipView.stories.tsx";

describe("WidgetPipView", () => {
    it("renders", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });
    it("is a card of a fixed size by default", () => {
        const { container } = render(<Default.Component />);
        const pipContainer = getByTestId(container, "widget-pip-container");
        expect(getComputedStyle(pipContainer).width).toBe("304px");
        expect(getComputedStyle(pipContainer).borderTopWidth).toBe("1px");
    });
    it("fills its window in the window variant", () => {
        const { container } = render(
            <div style={{ width: "500px", height: "300px" }}>
                <Default.Component variant="window" />
            </div>,
        );
        const pipContainer = getByTestId(container, "widget-pip-container");
        expect(getComputedStyle(pipContainer).width).toBe("500px");
        expect(getComputedStyle(pipContainer).height).toBe("300px");
        expect(getComputedStyle(pipContainer).borderTopWidth).toBe("0px");
    });
    it("detects back click action", async () => {
        const onBackClick = vi.fn();
        const { container, getByRole } = render(<Default.Component onBackClick={onBackClick} />);
        expect(container).toMatchSnapshot();

        const button = getByRole("button", { name: "Back" });
        await userEvent.click(button);
        expect(onBackClick).toHaveBeenCalled();
    });
    it("detects double click triggers back", async () => {
        const onBackClick = vi.fn();
        const { container } = render(<Default.Component onStartMoving={onBackClick} />);
        expect(container).toMatchSnapshot();

        const pipContainer = getByTestId(container, "widget-pip-container");
        await userEvent.dblClick(pipContainer);
        expect(onBackClick).toHaveBeenCalled();
    });
    it("detects on mouse down for drag", async () => {
        const onStartMoving = vi.fn();
        const { container } = render(<Default.Component onStartMoving={onStartMoving} />);
        expect(container).toMatchSnapshot();

        const pipContainer = getByTestId(container, "widget-pip-container");
        await userEvent.click(pipContainer);
        expect(onStartMoving).toHaveBeenCalled();
    });
});
