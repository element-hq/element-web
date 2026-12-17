/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@test-utils";
import { Menu } from "@vector-im/compound-web";

import { SetStatusView, type SetStatusViewActions, type SetStatusViewSnapshot } from "./SetStatusView";
import { MockViewModel } from "../core/viewmodel/MockViewModel";

class SetStatusViewModel extends MockViewModel<SetStatusViewSnapshot> implements SetStatusViewActions {
    public setStatus = vi.fn();
    public clearStatus = vi.fn();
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

    describe("menu variant", () => {
        const trigger = (): HTMLElement => screen.getByRole("menuitem", { name: "What's your status?" });

        /** The menu variant must be rendered inside a Menu, so render it in an open one. */
        function renderInMenu(vm: SetStatusViewModel): void {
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
