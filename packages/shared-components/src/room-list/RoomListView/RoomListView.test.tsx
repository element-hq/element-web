/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render, screen } from "@test-utils";
import userEvent from "@testing-library/user-event";
import { VirtuosoMockContext } from "react-virtuoso";
import { describe, it, expect, vi } from "vitest";

import {
    Default,
    Loading,
    Empty,
    EmptyWithoutCreatePermission,
    WithActiveFilter,
    SmallFlatList,
    LargeFlatList,
    SmallSectionList,
    LargeSectionList,
    EmptyPeopleFilter,
    EmptyRoomsFilter,
    EmptyUnreadFilter,
    EmptyInvitesFilter,
    EmptyMentionsFilter,
    Toast,
} from "./RoomListView.stories";

// Stable UUIDs so snapshots don't change between runs.
let uuidCounter = 0;
vi.spyOn(crypto, "randomUUID").mockImplementation(
    () => `00000000-0000-0000-0000-${String(++uuidCounter).padStart(12, "0")}` as ReturnType<typeof crypto.randomUUID>,
);

const renderWithMockContext = (component: React.ReactElement): ReturnType<typeof render> => {
    return render(component, {
        wrapper: ({ children }) => (
            <VirtuosoMockContext.Provider value={{ viewportHeight: 600, itemHeight: 52 }}>
                {children}
            </VirtuosoMockContext.Provider>
        ),
    });
};

describe("<RoomListView />", () => {
    it("renders Default story", () => {
        const { container } = renderWithMockContext(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders Loading story", () => {
        const { container } = renderWithMockContext(<Loading.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders Empty story", () => {
        const { container } = renderWithMockContext(<Empty.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders EmptyWithoutCreatePermission story", () => {
        const { container } = renderWithMockContext(<EmptyWithoutCreatePermission.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders WithActiveFilter story", () => {
        const { container } = renderWithMockContext(<WithActiveFilter.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders SmallFlatList story", () => {
        const { container } = renderWithMockContext(<SmallFlatList.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders LargeFlatList story", () => {
        const { container } = renderWithMockContext(<LargeFlatList.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders SmallSectionList story", () => {
        const { container } = renderWithMockContext(<SmallSectionList.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders LargeSectionList story", () => {
        const { container } = renderWithMockContext(<LargeSectionList.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders EmptyPeopleFilter story", () => {
        const { container } = renderWithMockContext(<EmptyPeopleFilter.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders EmptyRoomsFilter story", () => {
        const { container } = renderWithMockContext(<EmptyRoomsFilter.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders EmptyUnreadFilter story", () => {
        const { container } = renderWithMockContext(<EmptyUnreadFilter.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders EmptyInvitesFilter story", () => {
        const { container } = renderWithMockContext(<EmptyInvitesFilter.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders EmptyMentionsFilter story", () => {
        const { container } = renderWithMockContext(<EmptyMentionsFilter.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders Toast story", () => {
        const { container } = renderWithMockContext(<Toast.Component />);
        expect(container).toMatchSnapshot();
    });

    it("should call onToggleFilter when filter is clicked", async () => {
        const user = userEvent.setup();
        renderWithMockContext(<Default.Component />);

        await user.click(screen.getByRole("option", { name: "People" }));

        expect(Default.composed.args.onToggleFilter).toHaveBeenCalled();
    });

    it("should call createRoom when New room button is clicked", async () => {
        const user = userEvent.setup();
        renderWithMockContext(<Empty.Component />);

        await user.click(screen.getByRole("button", { name: "New room" }));

        expect(Empty.composed.args.createRoom).toHaveBeenCalled();
    });

    it("should call createChatRoom when Start chat button is clicked", async () => {
        const user = userEvent.setup();
        renderWithMockContext(<Empty.Component />);

        await user.click(screen.getByRole("button", { name: "Start chat" }));

        expect(Empty.composed.args.createChatRoom).toHaveBeenCalled();
    });

    it("should hide the Start chat button when canStartChat is false", () => {
        const { rerender } = renderWithMockContext(<Empty.Component canStartChat={false} />);

        expect(screen.queryByRole("button", { name: "Start chat" })).not.toBeInTheDocument();
        expect(screen.getByText("Get started by creating a room")).toBeInTheDocument();

        // Without any possible action, there is no description
        rerender(<Empty.Component canStartChat={false} canCreateRoom={false} />);
        expect(screen.queryByText(/Get started/)).not.toBeInTheDocument();
    });

    it("should call onToggleFilter when Show all chats is clicked in unread empty state", async () => {
        const user = userEvent.setup();
        renderWithMockContext(<EmptyUnreadFilter.Component />);

        await user.click(screen.getByRole("button", { name: "Show all chats" }));

        expect(EmptyUnreadFilter.composed.args.onToggleFilter).toHaveBeenCalled();
    });

    it("should call onToggleFilter when See all activity is clicked in invites empty state", async () => {
        const user = userEvent.setup();
        renderWithMockContext(<EmptyInvitesFilter.Component />);

        await user.click(screen.getByRole("button", { name: "See all activity" }));

        expect(EmptyInvitesFilter.composed.args.onToggleFilter).toHaveBeenCalled();
    });

    it("should call onToggleFilter when See all activity is clicked in mentions empty state", async () => {
        const user = userEvent.setup();
        renderWithMockContext(<EmptyMentionsFilter.Component />);

        await user.click(screen.getByRole("button", { name: "See all activity" }));

        expect(EmptyMentionsFilter.composed.args.onToggleFilter).toHaveBeenCalled();
    });

    it("should call closeToast when close button is clicked on toast", async () => {
        const user = userEvent.setup();
        renderWithMockContext(<Toast.Component />);

        await user.click(screen.getByRole("button", { name: "Close" }));

        expect(Toast.composed.args.closeToast).toHaveBeenCalled();
    });
});
