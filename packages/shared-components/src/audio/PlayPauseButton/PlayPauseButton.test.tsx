/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render } from "@test-utils";
import React from "react";
import userEvent from "@testing-library/user-event";
import { fn } from "storybook/test";
import { describe, it, expect } from "vitest";

import { Default, Playing, Disabled } from "./PlayPauseButton.stories.tsx";

describe("PlayPauseButton", () => {
    it("renders the button in default state", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the button in playing state", () => {
        const { container } = render(<Playing.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the button in disabled state", () => {
        const { container } = render(<Disabled.Component />);
        expect(container).toMatchSnapshot();
    });

    it("calls togglePlay when clicked", async () => {
        const user = userEvent.setup();
        const togglePlay = fn();

        const { getByRole } = render(<Default.Component togglePlay={togglePlay} />);
        await user.click(getByRole("button"));
        expect(togglePlay).toHaveBeenCalled();
    });

    it("preserves consumer class names alongside shared styles", () => {
        const { getByRole } = render(<Default.Component className="custom-play-pause-button" />);
        const button = getByRole("button");

        expect(button).toHaveClass("custom-play-pause-button");
        expect(button.className).toContain("PlayPauseButton-module_button");
    });
});
