/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@test-utils";
import React from "react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Default, LimitReached, NoResults, Searching, WithSelection } from "./ForwardMessagesView.stories";
import {
    ForwardMessagesView,
    type ForwardMessagesViewActions,
    type ForwardMessagesViewSnapshot,
} from "./ForwardMessagesView";
import { type RoomOfRoomPickerView } from "../../../core/RoomPickerView";
import { MockViewModel } from "../../../core/viewmodel/MockViewModel";

describe("ForwardMessagesView", () => {
    describe("Storybook snapshots", () => {
        beforeAll(() => {
            vi.useFakeTimers().setSystemTime(new Date("2025-08-01T12:00:00Z"));
        });

        afterAll(() => {
            vi.useRealTimers();
        });

        it("renders the default state", () => {
            const { container } = render(<Default.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders with chats picked", () => {
            const { container } = render(<WithSelection.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders while searching", () => {
            const { container } = render(<Searching.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders with no results", () => {
            const { container } = render(<NoResults.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders with the limit reached", () => {
            const { container } = render(<LimitReached.Component />);
            expect(container).toMatchSnapshot();
        });
    });

    describe("User interactions", () => {
        class TestViewModel extends MockViewModel<ForwardMessagesViewSnapshot> implements ForwardMessagesViewActions {
            public toggleRoom = vi.fn();
            public search = vi.fn();
            public unSelectLastRoom = vi.fn();
            public renderRoomAvatar = vi.fn();
            public forward = vi.fn();
            public cancel = vi.fn();
        }

        const room: RoomOfRoomPickerView = {
            id: "!room:matrix.org",
            name: "Room",
            description: "#room:matrix.org",
            selected: false,
        };

        function createVm(selectedRooms: RoomOfRoomPickerView[] = [], maxRooms = 5): TestViewModel {
            return new TestViewModel({
                rooms: [room],
                selectedRooms,
                placeholder: "Search",
                listTitle: "Chats",
                emptyListText: "No chats found",
                maxRooms,
            });
        }

        afterEach(() => {
            vi.clearAllMocks();
        });

        it("disables Forward while no chat is picked", () => {
            render(<ForwardMessagesView vm={createVm()} />);
            expect(screen.getByRole("button", { name: "Forward" })).toBeDisabled();
        });

        it("forwards when Forward is clicked", async () => {
            const user = userEvent.setup();
            const vm = createVm([{ ...room, selected: true }]);
            render(<ForwardMessagesView vm={vm} />);

            await user.click(screen.getByRole("button", { name: "Forward" }));

            expect(vm.forward).toHaveBeenCalledTimes(1);
        });

        it("cancels when Cancel is clicked", async () => {
            const user = userEvent.setup();
            const vm = createVm();
            render(<ForwardMessagesView vm={vm} />);

            await user.click(screen.getByRole("button", { name: "Cancel" }));

            expect(vm.cancel).toHaveBeenCalledTimes(1);
        });

        it("toggles a chat when it is clicked", async () => {
            const user = userEvent.setup();
            const vm = createVm();
            render(<ForwardMessagesView vm={vm} />);

            await user.click(screen.getByRole("option", { name: room.name }));

            expect(vm.toggleRoom).toHaveBeenCalledWith(room.id);
        });

        it("says nothing about the limit before it is reached", () => {
            render(<ForwardMessagesView vm={createVm([{ ...room, selected: true }], 2)} />);
            expect(screen.getByRole("status")).toBeEmptyDOMElement();
        });

        it("says when the most chats are picked", () => {
            render(<ForwardMessagesView vm={createVm([{ ...room, selected: true }], 1)} />);
            expect(screen.getByRole("status")).toHaveTextContent("You can forward to up to 1 chat at a time");
        });
    });
});
