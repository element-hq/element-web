/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, it, vi, afterEach, expect } from "vitest";

import * as stories from "./WidgetCapabilitiesPromptView.stories";
import {
    WidgetCapabilitiesPromptView,
    type WidgetCapabilitiesPromptViewActions,
    type WidgetCapabilitiesPromptViewSnapshot,
} from "./WidgetCapabilitiesPromptView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { Default, SomeDeclined, NotRemembered } = composeStories(stories);

describe("WidgetCapabilitiesPromptView", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("Storybook snapshots", () => {
        it("renders the default state", () => {
            const { container } = render(<Default />);
            expect(container).toMatchSnapshot();
        });

        it("renders some capabilities declined", () => {
            const { container } = render(<SomeDeclined />);
            expect(container).toMatchSnapshot();
        });

        it("renders without remembering the selection", () => {
            const { container } = render(<NotRemembered />);
            expect(container).toMatchSnapshot();
        });
    });

    describe("User interactions", () => {
        const toggleCapability = vi.fn();
        const setRememberSelection = vi.fn();
        const approve = vi.fn();
        const declineAll = vi.fn();

        class TestViewModel
            extends MockViewModel<WidgetCapabilitiesPromptViewSnapshot>
            implements WidgetCapabilitiesPromptViewActions
        {
            public toggleCapability = toggleCapability;
            public setRememberSelection = setRememberSelection;
            public approve = approve;
            public declineAll = declineAll;
        }

        const snapshot: WidgetCapabilitiesPromptViewSnapshot = {
            capabilities: [
                { id: "cap.one", label: "Do the first thing", approved: true },
                { id: "cap.two", label: "Do the second thing", description: "with detail", approved: false },
            ],
            rememberSelection: true,
        };

        it("shows each capability with its approval state and description", () => {
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            expect(screen.getByRole("checkbox", { name: "Do the first thing" })).toBeChecked();
            const second = screen.getByRole("checkbox", { name: "Do the second thing" });
            expect(second).not.toBeChecked();
            expect(second).toHaveAccessibleDescription("with detail");
        });

        it("shows the given intro and remember label in place of the defaults", () => {
            render(
                <WidgetCapabilitiesPromptView
                    vm={new TestViewModel({ ...snapshot, intro: "Custom intro", rememberLabel: "Custom remember" })}
                />,
            );

            expect(screen.getByText("Custom intro")).toBeInTheDocument();
            expect(screen.queryByText("This widget would like to:")).not.toBeInTheDocument();
            expect(screen.getByRole("switch", { name: "Custom remember" })).toBeInTheDocument();
        });

        it("should call toggleCapability when a capability is clicked", async () => {
            const user = userEvent.setup();
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("checkbox", { name: "Do the second thing" }));
            expect(toggleCapability).toHaveBeenCalledWith("cap.two");
        });

        it("should call setRememberSelection when the toggle is clicked", async () => {
            const user = userEvent.setup();
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("switch", { name: "Remember my selection for this widget" }));
            expect(setRememberSelection).toHaveBeenCalledWith(false);
        });

        it("should call approve when the approve button is clicked", async () => {
            const user = userEvent.setup();
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("button", { name: "Approve" }));
            expect(approve).toHaveBeenCalledTimes(1);
            expect(declineAll).not.toHaveBeenCalled();
        });

        it("should call declineAll when the decline button is clicked", async () => {
            const user = userEvent.setup();
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("button", { name: "Decline All" }));
            expect(declineAll).toHaveBeenCalledTimes(1);
            expect(approve).not.toHaveBeenCalled();
        });
    });
});
