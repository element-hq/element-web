/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen, within } from "@test-utils";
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
import { CapabilityGroup } from "./CapabilityGroup";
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
            groups: [
                {
                    id: CapabilityGroup.Messages,
                    capabilities: [
                        { id: "cap.one", label: "Do the first thing", approved: true },
                        { id: "cap.two", label: "Do the second thing", description: "with detail", approved: false },
                    ],
                },
                {
                    id: CapabilityGroup.Other,
                    capabilities: [
                        { id: "cap.three", label: "Do the risky thing", highRisk: true, approved: true },
                        {
                            id: "cap.four",
                            label: "Do the risky detailed thing",
                            description: "with more detail",
                            highRisk: true,
                            approved: true,
                        },
                    ],
                },
            ],
            rememberSelection: true,
            brand: "Test Brand",
        };

        it("shows each capability with its approval state and description", () => {
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            const first = screen.getByRole("checkbox", { name: "Do the first thing" });
            expect(first).toBeChecked();
            expect(first).not.toHaveAccessibleDescription();
            const second = screen.getByRole("checkbox", { name: "Do the second thing" });
            expect(second).not.toBeChecked();
            expect(second).toHaveAccessibleDescription("with detail");
        });

        it("shows each group of capabilities under its heading", () => {
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
                "Messages",
                "Other",
            ]);
            const firstGroup = screen.getByRole("group", { name: "Messages" });
            expect(firstGroup).not.toHaveAccessibleDescription();
            expect(within(firstGroup).getAllByRole("checkbox")).toHaveLength(2);
            expect(within(firstGroup).getByRole("checkbox", { name: "Do the first thing" })).toBeInTheDocument();
            const secondGroup = screen.getByRole("group", { name: "Other" });
            expect(within(secondGroup).getByRole("checkbox", { name: "Do the risky thing" })).toBeInTheDocument();
        });

        it("explains under the other group's heading that its risk is unknown", () => {
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            const description = "Test Brand cannot determine the sensitivity of the following actions.";
            expect(screen.getByText(description)).toBeInTheDocument();
            expect(screen.getByRole("group", { name: "Other" })).toHaveAccessibleDescription(description);
        });

        it("marks high-risk capabilities", () => {
            render(<WidgetCapabilitiesPromptView vm={new TestViewModel(snapshot)} />);

            expect(screen.getAllByText("Sensitive")).toHaveLength(2);
            expect(screen.getByRole("checkbox", { name: "Do the risky thing" })).toHaveAccessibleDescription(
                "Sensitive",
            );
            expect(screen.getByRole("checkbox", { name: "Do the risky detailed thing" })).toHaveAccessibleDescription(
                "Sensitive with more detail",
            );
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
