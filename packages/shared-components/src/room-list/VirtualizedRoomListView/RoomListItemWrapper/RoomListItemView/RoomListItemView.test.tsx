/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@test-utils";
import userEvent from "@testing-library/user-event";
// Use real browser input for interactions that depend on CSS :hover or :focus-visible.
import { commands, userEvent as browserUser } from "vitest/browser";
import { describe, it, expect } from "vitest";

import {
    Default,
    Selected,
    Bold,
    WithNotification,
    WithMention,
    WithVoiceCall,
    WithVideoCall,
    Invitation,
    UnsentMessage,
    NoMessagePreview,
    WithHoverMenu,
    WithoutHoverMenu,
} from "./RoomListItemView.stories";

describe("<RoomListItemView />", () => {
    it("renders Default story", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders Selected story", () => {
        const { container } = render(<Selected.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders Bold story", () => {
        const { container } = render(<Bold.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders WithNotification story", () => {
        const { container } = render(<WithNotification.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders WithMention story", () => {
        const { container } = render(<WithMention.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders WithVoiceCall story", () => {
        const { container } = render(<WithVoiceCall.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders WithVideoCall story", () => {
        const { container } = render(<WithVideoCall.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders Invitation story", () => {
        const { container } = render(<Invitation.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders UnsentMessage story", () => {
        const { container } = render(<UnsentMessage.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders NoMessagePreview story", () => {
        const { container } = render(<NoMessagePreview.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders WithHoverMenu story", () => {
        const { container } = render(<WithHoverMenu.Component />);
        expect(container).toMatchSnapshot();
    });

    it("should call onOpenRoom when clicked", async () => {
        const user = userEvent.setup();
        render(<Default.Component />);

        await user.click(screen.getByRole("option"));
        expect(Default.composed.args.onOpenRoom).toHaveBeenCalled();
    });

    it("should have aria-selected true when selected", () => {
        render(<Selected.Component />);
        expect(screen.getByRole("option")).toHaveAttribute("aria-selected", "true");
    });

    it("should have aria-selected false when not selected", () => {
        render(<Default.Component />);
        expect(screen.getByRole("option")).toHaveAttribute("aria-selected", "false");
    });

    it("should have tabIndex -1 when not focused", () => {
        render(<Default.Component />);
        expect(screen.getByRole("option")).toHaveAttribute("tabIndex", "-1");
    });

    it("should call onFocus when focused", () => {
        render(<Default.Component />);
        screen.getByRole("option").focus();
        expect(Default.composed.args.onFocus).toHaveBeenCalled();
    });

    it("should display notification decoration when present", () => {
        render(<WithNotification.Component />);
        expect(screen.getByTestId("notification-decoration")).toBeInTheDocument();
    });

    it("should hide notification decoration when not present", () => {
        render(<Default.Component />);
        expect(screen.queryByTestId("notification-decoration")).toBeNull();
    });

    const trigger = (name: string): HTMLElement | null => screen.queryByRole("button", { name });

    it("should show hover menu when showMoreOptionsMenu is true", async () => {
        render(<WithHoverMenu.Component />);

        await browserUser.hover(screen.getByRole("option"));
        expect(trigger("More Options")).not.toBeNull();
    });

    it("should hide hover menu when showMoreOptionsMenu is false", async () => {
        render(<WithoutHoverMenu.Component />);

        await browserUser.hover(screen.getByRole("option"));
        expect(trigger("More Options")).toBeNull();
    });

    it("should mount the hover menu only while the pointer is over the row", async () => {
        render(<WithHoverMenu.Component />);
        const option = screen.getByRole("option");
        expect(trigger("More Options")).toBeNull();

        await browserUser.hover(option);
        expect(trigger("More Options")).not.toBeNull();

        await browserUser.unhover(option);
        await waitFor(() => expect(trigger("More Options")).toBeNull());
    });

    it.each(["More Options", "Notification options"])(
        "should keep the hover menu mounted while the %s menu is open",
        async (name) => {
            render(<WithHoverMenu.Component showNotificationMenu={true} />);
            const option = screen.getByRole("option");

            await browserUser.hover(option);
            // Dispatched rather than clicked for real, which would leave the browser treating the
            // next programmatic focus as a mouse focus and defeat the keyboard test below.
            fireEvent.pointerDown(trigger(name)!, { button: 0, pointerType: "mouse" });
            await screen.findByRole("menu", { name });

            // The menu opens in a portal, so the pointer is over that rather than the row, and the
            // row must not unmount the trigger the menu hangs off.
            fireEvent.mouseLeave(option);

            // Searched among hidden nodes because the open menu is modal, which puts everything
            // outside it, the trigger included, behind an aria-hidden.
            expect(screen.queryByRole("button", { name, hidden: true })).not.toBeNull();
            expect(screen.getByRole("menu", { name })).toBeInTheDocument();
        },
    );

    it("reveals the hover menu on keyboard focus and clears it when focus leaves", async () => {
        // isFocused focuses the row via the keyboard on mount, so the hover menu is revealed.
        const { container } = render(<WithHoverMenu.Component isFocused={true} />);
        const option = screen.getByRole("option");
        const moreButton = container.querySelector('[aria-label="More Options"]');

        expect(option.className).toMatch(/keyboardActive/);
        expect(moreButton).toBeVisible();

        // Focus leaving the row hides the menu again.
        option.blur();
        await waitFor(() => expect(option.className).not.toMatch(/keyboardActive/));
        expect(moreButton).not.toBeVisible();
    });

    it("restores focus to the notification trigger after clicking the row and tabbing to it", async () => {
        render(
            <>
                <WithHoverMenu.Component showNotificationMenu={true} />
                <button type="button">Next control</button>
            </>,
        );

        await browserUser.click(screen.getByRole("option"));
        await browserUser.keyboard("{Tab}{Tab}");
        const notificationButton = screen.getByRole("button", { name: "Notification options" });
        expect(notificationButton).toHaveFocus();

        await browserUser.keyboard("{Enter}");
        await screen.findByRole("menu", { name: "Notification options" });
        await commands.parkPointer();
        await browserUser.keyboard("{ArrowDown}");
        // Need to wait for the focus to change before pressing escape
        await waitFor(() => expect(screen.getAllByRole("menuitemradio")[1]).toHaveFocus());
        await browserUser.keyboard("{Escape}");

        await waitFor(() => expect(notificationButton).toHaveFocus());
        expect(notificationButton).toBeVisible();

        await browserUser.keyboard("{Tab}");
        expect(screen.getByRole("button", { name: "Next control" })).toHaveFocus();
        await waitFor(() => expect(notificationButton).not.toBeInTheDocument());
    });
});
