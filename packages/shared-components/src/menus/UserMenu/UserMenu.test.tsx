/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen, waitFor } from "@test-utils";
import React from "react";
import { describe, it, expect } from "vitest";
import userEvent from "@testing-library/user-event";

import {
    Default,
    LongerName,
    Condensed,
    Guest,
    Open,
    NoAvatar,
    WithStatus,
    WithStatusOpen,
    WithStatusDropdownOpen,
} from "./UserMenu.stories.tsx";

describe("UserMenu", () => {
    it("renders a button", async () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders a button with a longer name", async () => {
        const { container } = render(<LongerName.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders condensed view", async () => {
        const { container } = render(<Condensed.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders the status emoji when set", async () => {
        const { container } = render(<WithStatus.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders a menu", async () => {
        const { baseElement, getByRole } = render(<Default.Component />);
        await userEvent.click(getByRole("button"));
        expect(baseElement).toMatchSnapshot();
    });
    it("renders a guest menu", async () => {
        const { baseElement, getByRole } = render(<Guest.Component />);
        await userEvent.click(getByRole("button"));
        expect(baseElement).toMatchSnapshot();
    });
    it("renders an open menu", async () => {
        const { baseElement } = render(<Open.Component />);
        expect(baseElement).toMatchSnapshot();
    });
    it("renders a menu without an avatar", async () => {
        const { baseElement } = render(<NoAvatar.Component />);
        expect(baseElement).toMatchSnapshot();
    });
    it("renders an open menu with user status", async () => {
        const { container } = render(<WithStatusOpen.Component />);
        expect(container).toMatchSnapshot();
    });

    describe("set status", () => {
        // The user menu may not be visible on the first frame while it is positioned
        const trigger = (): Promise<HTMLElement> => screen.findByRole("menuitem", { name: "What's your status?" });
        const away = (): HTMLElement | null => screen.queryByRole("menuitem", { name: "🌴Away" });

        it("opens the status choices as a menu beside the user menu", async () => {
            render(<WithStatusDropdownOpen.Component />);
            const button = await trigger();
            expect(button).toHaveAttribute("aria-haspopup", "menu");

            await userEvent.click(button);

            expect(away()).toBeVisible();
            expect(button).toHaveAttribute("aria-expanded", "true");
        });

        it("sets a status and leaves the user menu open", async () => {
            render(<WithStatusDropdownOpen.Component />);
            const setStatus = WithStatusDropdownOpen.input.args.setStatusViewModel!.setStatus;

            await userEvent.click(await trigger());
            await userEvent.click(away()!);

            expect(setStatus).toHaveBeenCalledWith({ emoji: "🌴", text: "Away" });
            await waitFor(() => expect(away()).not.toBeInTheDocument());
            expect(screen.getByRole("menuitem", { name: "All settings" })).toBeVisible();
        });

        it("can be reached with the arrow keys and used with the keyboard", async () => {
            render(<WithStatusDropdownOpen.Component />);
            const setStatus = WithStatusDropdownOpen.input.args.setStatusViewModel!.setStatus;
            const button = await trigger();
            button.closest<HTMLElement>("[role=menu]")!.focus();

            // The status trigger is the first item in the user menu
            await userEvent.keyboard("{ArrowDown}");
            expect(button).toHaveFocus();

            await userEvent.keyboard("{ArrowRight}");
            await waitFor(() => expect(screen.getByRole("menuitem", { name: "💬In a meeting" })).toHaveFocus());

            await userEvent.keyboard("{Enter}");

            expect(setStatus).toHaveBeenCalledWith({ emoji: "💬", text: "In a meeting" });
            expect(screen.getByRole("menuitem", { name: "All settings" })).toBeVisible();
        });

        it("closes only the status menu on Escape", async () => {
            render(<WithStatusDropdownOpen.Component />);
            await userEvent.click(await trigger());

            await userEvent.keyboard("{Escape}");

            await waitFor(() => expect(away()).not.toBeInTheDocument());
            expect(screen.getByRole("menuitem", { name: "All settings" })).toBeVisible();
        });
    });
});
