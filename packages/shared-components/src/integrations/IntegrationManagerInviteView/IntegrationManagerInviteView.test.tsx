/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, it, vi, afterEach, expect } from "vitest";

import * as stories from "./IntegrationManagerInviteView.stories";
import {
    IntegrationManagerInviteView,
    type IntegrationManagerInviteViewActions,
    type IntegrationManagerInviteViewSnapshot,
} from "./IntegrationManagerInviteView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { Default, Unencrypted, HistoryNotShared, Narrow, NoDisplayName, Loading } = composeStories(stories);

describe("IntegrationManagerInviteView", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("Storybook snapshots", () => {
        it("renders the default state", () => {
            const { container } = render(<Default />);
            expect(container).toMatchSnapshot();
        });

        it("renders in an unencrypted room", () => {
            const { container } = render(<Unencrypted />);
            expect(container).toMatchSnapshot();
        });

        it("renders in a narrow window", () => {
            const { container } = render(<Narrow />);
            expect(container).toMatchSnapshot();
        });

        it("renders without history being shared", () => {
            const { container } = render(<HistoryNotShared />);
            expect(container).toMatchSnapshot();
        });

        it("renders without a display name", () => {
            const { container } = render(<NoDisplayName />);
            expect(container).toMatchSnapshot();
        });

        it("renders while loading", () => {
            const { container } = render(<Loading />);
            expect(container).toMatchSnapshot();
        });
    });

    describe("User interactions", () => {
        const invite = vi.fn();
        const cancel = vi.fn();

        class TestViewModel
            extends MockViewModel<IntegrationManagerInviteViewSnapshot>
            implements IntegrationManagerInviteViewActions
        {
            public invite = invite;
            public cancel = cancel;
        }

        const snapshot: IntegrationManagerInviteViewSnapshot = {
            userId: "@bot:example.org",
            displayName: "Helpful Bot",
            roomName: "Team room",
            sharesHistory: true,
            encrypted: true,
            loading: false,
        };

        it("names the invitee and the room, and warns that encrypted history will be shared", () => {
            render(<IntegrationManagerInviteView vm={new TestViewModel(snapshot)} />);

            expect(
                screen.getByText((_, element) => {
                    return (
                        element?.tagName === "P" &&
                        element.textContent === "Integration manager wants to invite @bot:example.org to Team room."
                    );
                }),
            ).toBeInTheDocument();
            expect(screen.getByText("Team room").tagName).toBe("STRONG");
            expect(screen.getByText("Helpful Bot")).toBeInTheDocument();
            expect(
                screen.getByText(
                    "@bot:example.org may be able to read the room’s encrypted messages before it joined.",
                ),
            ).toBeInTheDocument();
            expect(
                screen.getByText("It may be able to invite accounts to the room that can also read messages."),
            ).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Invite and share history" })).toBeEnabled();
        });

        it("warns that history will be shared in an unencrypted room", () => {
            render(<IntegrationManagerInviteView vm={new TestViewModel({ ...snapshot, encrypted: false })} />);

            expect(
                screen.getByText("@bot:example.org may be able to read the room’s messages before it joined."),
            ).toBeInTheDocument();
            expect(
                screen.getByText("It may be able to invite accounts to the room that can also read messages."),
            ).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Invite and share history" })).toBeEnabled();
        });

        it("does not warn about history when it would not be shared", () => {
            render(<IntegrationManagerInviteView vm={new TestViewModel({ ...snapshot, sharesHistory: false })} />);

            expect(screen.queryByText(/messages before it joined/)).not.toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Invite" })).toBeEnabled();
        });

        it("names the invitee by their Matrix ID without a display name", () => {
            render(<IntegrationManagerInviteView vm={new TestViewModel({ ...snapshot, displayName: undefined })} />);

            // Once as the name, and once as the Matrix ID below it
            expect(screen.getAllByText("@bot:example.org")).toHaveLength(2);
        });

        it("focuses cancel first", () => {
            render(<IntegrationManagerInviteView vm={new TestViewModel(snapshot)} />);

            expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
        });

        it("shows a spinner in place of the invitee while loading, and still lets the user invite", async () => {
            const user = userEvent.setup();
            render(<IntegrationManagerInviteView vm={new TestViewModel({ ...snapshot, loading: true })} />);

            expect(screen.getByRole("progressbar", { name: "Loading…" })).toBeInTheDocument();
            expect(screen.queryByText("Helpful Bot")).not.toBeInTheDocument();
            await user.click(screen.getByRole("button", { name: "Invite and share history" }));
            expect(invite).toHaveBeenCalledTimes(1);
        });

        it("should call invite when the invite button is clicked", async () => {
            const user = userEvent.setup();
            render(<IntegrationManagerInviteView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("button", { name: "Invite and share history" }));
            expect(invite).toHaveBeenCalledTimes(1);
            expect(cancel).not.toHaveBeenCalled();
        });

        it("should call cancel when the cancel button is clicked", async () => {
            const user = userEvent.setup();
            render(<IntegrationManagerInviteView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("button", { name: "Cancel" }));
            expect(cancel).toHaveBeenCalledTimes(1);
            expect(invite).not.toHaveBeenCalled();
        });
    });
});
