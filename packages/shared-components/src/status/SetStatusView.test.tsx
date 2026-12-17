/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@test-utils";
import { Menu } from "@vector-im/compound-web";

import {
    SetStatusView,
    type SetStatusViewActions,
    type SetStatusViewModel as SetStatusViewModelType,
    type SetStatusViewSnapshot,
} from "./SetStatusView";
import { MockViewModel } from "../core/viewmodel/MockViewModel";
import { BaseViewModel } from "../core/viewmodel/BaseViewModel";
import { type UserStatus } from "../core/userStatus";

class SetStatusViewModel extends MockViewModel<SetStatusViewSnapshot> implements SetStatusViewActions {
    public setStatus = vi.fn();
    public clearStatus = vi.fn();
}

/** Not a mock View Model, for when we actually need the status to update in a test, which the MockViewModel can't do. */
class LiveSetStatusViewModel extends BaseViewModel<SetStatusViewSnapshot, undefined> implements SetStatusViewActions {
    public constructor(snapshot: SetStatusViewSnapshot) {
        super(undefined, snapshot);
    }

    public setStatus = vi.fn((userStatus: UserStatus): void => this.snapshot.merge({ userStatus }));
    public clearStatus = vi.fn((): void => this.snapshot.merge({ userStatus: undefined }));
}

/**
 * Open the dropdown and pick the "Custom…" entry, leaving it ready to enter a
 * custom status / pick an emoji.
 */
async function openCustomEditor(): Promise<void> {
    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.click(screen.getByRole("option", { name: "✍️Custom…" }));
}

describe("SetStatusView", () => {
    it("lets the user type a custom status", async () => {
        const vm = new SetStatusViewModel({});
        render(<SetStatusView vm={vm} />);

        await openCustomEditor();

        await userEvent.type(screen.getByRole("textbox", { name: "What's your status?" }), "Happy");
        await userEvent.click(await screen.findByRole("button", { name: "Save" }));

        expect(vm.setStatus).toHaveBeenCalledWith({ emoji: "😄", text: "Happy" });
    });

    it("sets a custom status with an emoji chosen from the picker", async () => {
        const vm = new SetStatusViewModel({});
        render(<SetStatusView vm={vm} />);

        await openCustomEditor();

        await userEvent.click(screen.getByRole("button", { name: "Choose Emoji" }));
        // Pick from the always-rendered quick reactions row
        await userEvent.click(await screen.findByText("🤩"));

        await userEvent.type(screen.getByRole("textbox", { name: "What's your status?" }), "Starstruck");
        await userEvent.click(await screen.findByRole("button", { name: "Save" }));

        expect(vm.setStatus).toHaveBeenCalledWith({ emoji: "🤩", text: "Starstruck" });
    });

    it("starts in the custom editor if initialCustomMode is set", async () => {
        const vm = new SetStatusViewModel({});
        render(<SetStatusView vm={vm} initialCustomMode={true} />);

        await userEvent.type(screen.getByRole("textbox", { name: "What's your status?" }), "Happy");
        await userEvent.click(await screen.findByRole("button", { name: "Save" }));

        expect(vm.setStatus).toHaveBeenCalledWith({ emoji: "😄", text: "Happy" });
    });

    it("returns to the set status prompt if the custom editor is cancelled", async () => {
        const vm = new SetStatusViewModel({});
        render(<SetStatusView vm={vm} />);

        await openCustomEditor();

        await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

        expect(vm.setStatus).not.toHaveBeenCalled();
        expect(screen.getByRole("combobox")).toBeInTheDocument();
        expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    });

    it("moves focus between the set status prompt and the clear button as the status changes", async () => {
        const mockSnapshot = {} as SetStatusViewSnapshot;
        const vm = new LiveSetStatusViewModel(mockSnapshot);
        render(<SetStatusView vm={vm} />);

        await userEvent.click(screen.getByRole("combobox"));
        await userEvent.click(screen.getByRole("option", { name: "🌴Away" }));
        const clearButton = screen.getByRole("button", { name: "Clear status" });
        expect(clearButton).toHaveFocus();

        await userEvent.keyboard("{Enter}");

        expect(vm.clearStatus).toHaveBeenCalled();
        expect(screen.getByRole("combobox", { name: "What's your status?" })).toHaveFocus();
    });

    describe("menu variant", () => {
        const trigger = (): HTMLElement => screen.getByRole("menuitem", { name: "What's your status?" });

        /** The menu variant must be rendered inside a Menu, so render it in an open one. */
        function renderInMenu(vm: SetStatusViewModelType): void {
            render(
                <Menu open={true} onOpenChange={() => {}} title="Parent menu" trigger={<button>Open menu</button>}>
                    <SetStatusView vm={vm} variant="menu" />
                </Menu>,
            );
        }

        it("shows the statuses as a menu", async () => {
            const vm = new SetStatusViewModel({});
            renderInMenu(vm);
            expect(trigger()).toHaveAttribute("aria-haspopup", "menu");

            await userEvent.click(trigger());

            expect(screen.getByRole("menu", { name: "What's your status?" })).toBeInTheDocument();
            expect(screen.getByRole("menuitem", { name: "🌴Away" })).toBeInTheDocument();
        });

        it("can be reached and used with the keyboard", async () => {
            const vm = new SetStatusViewModel({});
            renderInMenu(vm);
            trigger().closest<HTMLElement>("[role=menu]")!.focus();

            // The parent menu's arrow keys reach the trigger, and the right arrow opens the statuses
            await userEvent.keyboard("{ArrowDown}");
            expect(trigger()).toHaveFocus();
            await userEvent.keyboard("{ArrowRight}");
            await waitFor(() => expect(screen.getByRole("menuitem", { name: "💬In a meeting" })).toHaveFocus());

            await userEvent.keyboard("{ArrowDown}{Enter}");

            expect(vm.setStatus).toHaveBeenCalledWith({ emoji: "💡", text: "Focus Time" });
        });

        it("makes the clear button a menu item the keyboard reaches, leaving the menu open", async () => {
            const vm = new SetStatusViewModel({ userStatus: { emoji: "🌴", text: "Away" } });
            const onOpenChange = vi.fn();
            render(
                <Menu open={true} onOpenChange={onOpenChange} title="Parent menu" trigger={<button>Open menu</button>}>
                    <SetStatusView vm={vm} variant="menu" />
                </Menu>,
            );
            const clearButton = screen.getByRole("menuitem", { name: "Clear status" });
            clearButton.closest<HTMLElement>("[role=menu]")!.focus();

            await userEvent.keyboard("{ArrowDown}");
            expect(clearButton).toHaveFocus();
            await userEvent.keyboard("{Enter}");

            expect(vm.clearStatus).toHaveBeenCalledTimes(1);
            expect(onOpenChange).not.toHaveBeenCalledWith(false);
        });

        it("keeps focus in the menu as the status is set and cleared with the keyboard", async () => {
            const vm = new LiveSetStatusViewModel({});
            renderInMenu(vm);
            trigger().focus();

            await userEvent.keyboard("{ArrowRight}");
            await waitFor(() => expect(screen.getByRole("menuitem", { name: "💬In a meeting" })).toHaveFocus());
            await userEvent.keyboard("{Enter}");

            const clearButton = screen.getByRole("menuitem", { name: "Clear status" });
            await waitFor(() => expect(clearButton).toHaveFocus());

            await userEvent.keyboard("{Enter}");

            await waitFor(() => expect(trigger()).toHaveFocus());
        });

        it("sets a preset status", async () => {
            const vm = new SetStatusViewModel({});
            renderInMenu(vm);

            await userEvent.click(trigger());
            await userEvent.click(screen.getByRole("menuitem", { name: "🌴Away" }));

            expect(vm.setStatus).toHaveBeenCalledWith({ emoji: "🌴", text: "Away" });
        });

        it("opens the custom editor from the menu", async () => {
            const vm = new SetStatusViewModel({});
            renderInMenu(vm);

            await userEvent.click(trigger());
            await userEvent.click(screen.getByRole("menuitem", { name: "✍️Custom…" }));

            expect(screen.getByRole("textbox", { name: "What's your status?" })).toBeInTheDocument();
        });

        it("does not open when disabled", async () => {
            const vm = new SetStatusViewModel({ disabled: true });
            renderInMenu(vm);

            await userEvent.click(trigger());

            expect(screen.queryByRole("menu", { name: "What's your status?" })).not.toBeInTheDocument();
        });
    });
});
