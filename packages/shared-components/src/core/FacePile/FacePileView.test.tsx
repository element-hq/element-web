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
import { describe, it, vi, expect } from "vitest";

import * as stories from "./FacePileView.stories";
import { FacePileView, type FacePileViewActions, type FacePileViewSnapshot } from "./FacePileView";
import { MockViewModel } from "../viewmodel";
import { MockMemberAvatarViewModel } from "./FacePileView.stories";

const { Default, WithOverflowAndSummary, WithTooltip, MemberTooltips, Pill, PillPressed } = composeStories(stories);

class TestViewModel extends MockViewModel<FacePileViewSnapshot> implements FacePileViewActions {
    public onClick = vi.fn();
    public onMemberClick = vi.fn();
}

const members = (): MockMemberAvatarViewModel[] => [
    new MockMemberAvatarViewModel({ id: "@bob:m.org", name: "Bob" }),
    new MockMemberAvatarViewModel({ id: "@riley:m.org", name: "Riley" }),
];

describe("FacePileView", () => {
    describe("Storybook snapshots", () => {
        it.each([
            ["default", Default],
            ["with overflow and summary", WithOverflowAndSummary],
            ["with tooltip", WithTooltip],
            ["with member tooltips", MemberTooltips],
            ["as a pill", Pill],
            ["as a pressed pill", PillPressed],
        ])("renders %s", (_, Story) => {
            const { container } = render(<Story />);
            expect(container).toMatchSnapshot();
        });
    });

    it("renders nothing without members or a summary", () => {
        const vm = new TestViewModel({ memberAvatarViewModels: [] });
        const { container } = render(<FacePileView vm={vm} />);
        expect(container).toBeEmptyDOMElement();
    });

    it("renders the summary without members", () => {
        const vm = new TestViewModel({ memberAvatarViewModels: [], summary: "0" });
        render(<FacePileView vm={vm} />);
        expect(screen.getByTestId("face-pile")).toHaveTextContent("0");
    });

    it("renders the overflow icon and summary", () => {
        const vm = new TestViewModel({ memberAvatarViewModels: members(), overflow: true, summary: "2 people" });
        render(<FacePileView vm={vm} />);
        expect(screen.getByText("2 people")).toBeInTheDocument();
        expect(screen.getByTestId("face-pile").querySelector("svg")).toBeInTheDocument();
    });

    it("is not a button unless clickable", () => {
        const vm = new TestViewModel({ memberAvatarViewModels: members(), tooltipLabel: "People" });
        render(<FacePileView vm={vm} />);
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
        // It can still be focused to show its tooltip.
        expect(screen.getByTestId("face-pile")).toHaveAttribute("tabindex", "0");
    });

    it("calls onClick on click, Enter and Space without bubbling", async () => {
        const user = userEvent.setup();
        const parentClick = vi.fn();
        const vm = new TestViewModel({
            memberAvatarViewModels: members(),
            isClickable: true,
            isPressed: true,
            ariaLabel: "2 members",
        });
        render(
            <div onClick={parentClick}>
                <FacePileView vm={vm} />
            </div>,
        );

        const button = screen.getByRole("button", { name: "2 members" });
        expect(button).toHaveAttribute("aria-pressed", "true");

        await user.click(button);
        button.focus();
        await user.keyboard("{Enter}");
        await user.keyboard(" ");
        expect(vm.onClick).toHaveBeenCalledTimes(3);
        expect(parentClick).not.toHaveBeenCalled();
    });

    it("shows a tooltip for the whole face pile", async () => {
        const user = userEvent.setup();
        const vm = new TestViewModel({
            memberAvatarViewModels: members(),
            isClickable: true,
            showMemberTooltips: true,
            tooltipLabel: "People",
            tooltipCaption: "Bob and Riley",
        });
        render(<FacePileView vm={vm} />);

        await user.hover(screen.getByRole("button"));
        // A tooltip label names the button rather than describing it.
        await expect(screen.findByRole("button", { name: "People" })).resolves.toHaveAccessibleDescription(
            "Bob and Riley",
        );
        // Per-member tooltips are not used alongside a face pile tooltip.
        expect(screen.queryByText("Bob")).not.toBeInTheDocument();
    });

    it("shows a tooltip and handles clicks for each member", async () => {
        const user = userEvent.setup();
        const vm = new TestViewModel({
            memberAvatarViewModels: members(),
            showMemberTooltips: true,
            isMemberClickable: true,
        });
        render(<FacePileView vm={vm} />);

        // Compound renders a clickable avatar as a <button> with the img role, named by its tooltip.
        const bob = screen.getByRole("img", { name: "Bob" });
        expect(bob.tagName).toBe("BUTTON");
        await user.hover(bob);
        await expect(screen.findByText("Bob")).resolves.toBeVisible();

        await user.click(bob);
        expect(vm.onMemberClick).toHaveBeenCalledWith("@bob:m.org");
        expect(vm.onClick).not.toHaveBeenCalled();
    });
});
