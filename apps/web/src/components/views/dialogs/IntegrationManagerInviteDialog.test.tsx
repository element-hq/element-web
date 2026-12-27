/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { HistoryVisibility, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { mkStubRoom, stubClient } from "test-utils";

import { IntegrationManagerInviteDialog } from "./IntegrationManagerInviteDialog";

describe("IntegrationManagerInviteDialog", () => {
    const onFinished = vi.fn();
    let client: MatrixClient;
    let room: Room;

    beforeEach(() => {
        client = stubClient();
        room = mkStubRoom("!room:example.org", "Team room", client);
        room.getHistoryVisibility = vi.fn().mockReturnValue(HistoryVisibility.Joined);
        onFinished.mockClear();
    });

    function renderDialog(): void {
        render(
            <IntegrationManagerInviteDialog
                client={client}
                room={room}
                userId="@bot:example.org"
                onFinished={onFinished}
            />,
        );
    }

    it("asks whether to invite the user", async () => {
        renderDialog();

        expect(screen.getByRole("dialog", { name: "Invite @bot:example.org to this room?" })).toBeInTheDocument();
        expect(screen.getByText("Team room")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Invite" })).toBeEnabled();
        // The invitee is shown once their profile has loaded
        expect(screen.getByRole("progressbar", { name: "Loading…" })).toBeInTheDocument();
        expect(await screen.findAllByText("@bot:example.org")).toHaveLength(2);
    });

    it("finishes confirmed when the user invites, saying they were not warned that history is shared", async () => {
        const user = userEvent.setup();
        renderDialog();

        await user.click(screen.getByRole("button", { name: "Invite" }));
        expect(onFinished).toHaveBeenCalledWith(true, false);
    });

    it("finishes confirmed when the user invites, saying they were warned that history is shared", async () => {
        vi.mocked(room.getHistoryVisibility).mockReturnValue(HistoryVisibility.Shared);
        const user = userEvent.setup();
        renderDialog();

        await user.click(screen.getByRole("button", { name: "Invite and share history" }));
        expect(onFinished).toHaveBeenCalledWith(true, true);
    });

    it("finishes declined when the user cancels", async () => {
        const user = userEvent.setup();
        renderDialog();

        await user.click(screen.getByRole("button", { name: "Cancel" }));
        expect(onFinished).toHaveBeenCalledWith(false);
    });

    // A key press meant for the integration manager may land on the dialog as it opens, so it must not invite
    it.each(["{Enter}", " "])("focuses Cancel when it opens, so that pressing %j does not invite", async (key) => {
        const user = userEvent.setup();
        renderDialog();
        await screen.findAllByText("@bot:example.org");

        expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
        await user.keyboard(key);
        // The key press cancels: the only answer given is "not confirmed"
        expect(onFinished.mock.calls.map(([confirmed]) => confirmed)).toEqual([false]);
    });
});
