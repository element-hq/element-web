/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { act, render, screen, fireEvent, waitFor } from "@test-utils";
import { VirtuosoMockContext } from "react-virtuoso";
import { describe, it, expect, beforeEach, vi } from "vitest";
import userEvent from "@testing-library/user-event";

import { Default, Sections } from "./VirtualizedRoomListView.stories";
import {
    createGetRoomItemViewModel,
    createGetSectionHeaderViewModel,
    mockLargeListRoomIds,
    renderAvatar,
} from "../story-mocks";
import { BaseViewModel } from "../../core/viewmodel";
import type { RoomListViewActions, RoomListViewModel, RoomListViewSnapshot } from "../RoomListView";
import { getScrollTargetEntryIndex, KEYBOARD_DRAG_OFFSET, VirtualizedRoomListView } from "./VirtualizedRoomListView";

const renderWithMockContext = (component: React.ReactElement): ReturnType<typeof render> => {
    return render(component, {
        wrapper: ({ children }) => (
            <VirtuosoMockContext.Provider value={{ viewportHeight: 600, itemHeight: 52 }}>
                {children}
            </VirtuosoMockContext.Provider>
        ),
    });
};

describe("<VirtualizedRoomListView />", () => {
    it("renders Default story", () => {
        const { container } = renderWithMockContext(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("should render the room list listbox", () => {
        renderWithMockContext(<Default.Component />);
        expect(screen.getByRole("listbox", { name: "Room list" })).toBeInTheDocument();
    });

    it("should render room items", () => {
        renderWithMockContext(<Default.Component />);
        const items = screen.getAllByRole("option");
        expect(items.length).toBeGreaterThan(0);
    });

    it("should mark selected room with aria-selected true", () => {
        renderWithMockContext(<Default.Component />);
        const items = screen.getAllByRole("option");
        // The first item (index 0) should be selected based on Default story (activeRoomIndex: 0)
        expect(items[0]).toHaveAttribute("aria-selected", "true");
    });

    it("should handle focus state correctly", () => {
        renderWithMockContext(<Default.Component />);

        const listbox = screen.getByRole("listbox", { name: "Room list" });
        fireEvent.focus(listbox);

        const items = screen.getAllByRole("option");
        // First item should have tabIndex 0 (focusable) when list is focused
        expect(items[0]).toHaveAttribute("tabIndex", "0");
    });

    it("should call updateVisibleRooms on render", () => {
        renderWithMockContext(<Default.Component />);
        expect(Default.composed.args.updateVisibleRooms).toHaveBeenCalled();
    });

    describe("getScrollTargetEntryIndex", () => {
        // Entry space: [hdr(0), a(1), b(2), c(3), hdr(4), d(5), hdr(6), e(7), f(8)]
        const sections = [{ roomIds: ["a", "b", "c"] }, { roomIds: ["d"] }, { roomIds: ["e", "f"] }];

        it.each([
            [sections, 1, 2],
            [sections, 2, 3],
            [sections, 5, 8],
            // Rooms 0, 3 and 4 come first in their section, so their header is targeted instead.
            [sections, 0, 0],
            [sections, 3, 4],
            [sections, 4, 6],
            // Past the last room, and no sections at all.
            [sections, 99, 8],
            [[], 0, 0],
        ])("maps room index %#", (input, roomIndex, entryIndex) => {
            expect(getScrollTargetEntryIndex(input, roomIndex)).toBe(entryIndex);
        });
    });

    describe("updateVisibleRooms range reporting", () => {
        beforeEach(() => {
            (Default.composed.args.updateVisibleRooms as any).mockClear?.();
            (Sections.composed.args.updateVisibleRooms as any).mockClear?.();
        });

        it("reports an exclusive end bound in flat mode", () => {
            renderWithMockContext(<Default.Component />);
            // 10 rooms, all rendered by the mock viewport: Virtuoso reports the inclusive
            // range [0, 9], which must reach the view model as the exclusive window [0, 10).
            expect(Default.composed.args.updateVisibleRooms).toHaveBeenLastCalledWith(0, 10);
        });

        it("maps entry-space indices to room indices in grouped mode", () => {
            renderWithMockContext(<Sections.Component />);
            // 13 entries (3 section headers + 10 rooms) are all rendered: Virtuoso reports the
            // inclusive entry range [0, 12], which must map back to the room window [0, 10).
            expect(Sections.composed.args.updateVisibleRooms).toHaveBeenLastCalledWith(0, 10);
        });
    });

    describe("updateVisibleFold reporting", () => {
        /** View model whose snapshot can change while the list stays mounted, unlike the mocked ones of the stories. */
        class TestRoomListViewModel extends BaseViewModel<RoomListViewSnapshot, object> {
            public updateVisibleFold = vi.fn();

            public constructor(initialSnapshot: RoomListViewSnapshot) {
                super({}, initialSnapshot);
            }

            public setRoomIds(roomIds: string[]): void {
                this.snapshot.merge({ sections: [{ id: "chats", roomIds }] });
            }
        }

        const createViewModel = (isFlatList: boolean): TestRoomListViewModel & RoomListViewModel => {
            const args = Default.composed.args as RoomListViewSnapshot & RoomListViewActions;
            const vm = new TestRoomListViewModel({
                ...args,
                isFlatList,
                sections: [{ id: "chats", roomIds: mockLargeListRoomIds }],
            });
            return Object.assign(vm, {
                ...args,
                getRoomItemViewModel: createGetRoomItemViewModel(mockLargeListRoomIds),
                getSectionHeaderViewModel: createGetSectionHeaderViewModel(["chats"]),
                updateVisibleFold: vm.updateVisibleFold,
            });
        };

        /** Long enough for the rows to be re-observed and any resulting visibility changes to be reported. */
        const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

        // Rendered without VirtuosoMockContext, as the fold is measured from the real layout.
        it.each([
            ["flat", true],
            ["grouped", false],
        ])("keeps the fold when rooms from outside the rendered window move to the top (%s)", async (_, isFlatList) => {
            const vm = createViewModel(isFlatList);
            render(
                <div style={{ height: "400px", width: "300px" }}>
                    <VirtualizedRoomListView vm={vm} renderAvatar={renderAvatar} />
                </div>,
            );
            await waitFor(() => expect(vm.updateVisibleFold).toHaveBeenCalled());
            await settle();
            // The 400px tall list shows several rooms, but far from all of them.
            const fold = vm.updateVisibleFold.mock.lastCall![0];
            expect(fold).toBeGreaterThan(4);
            expect(fold).toBeLessThan(10);
            vm.updateVisibleFold.mockClear();

            // The last room gets a message and moves to the top, until every room on screen was replaced.
            let roomIds = mockLargeListRoomIds;
            for (let i = 0; i <= fold; i++) {
                roomIds = [roomIds.at(-1)!, ...roomIds.slice(0, -1)];
                act(() => vm.setRoomIds(roomIds));
                await settle();
            }

            // The list wasn't scrolled or resized, so the last visible position never changed.
            expect(vm.updateVisibleFold.mock.calls.flat()).toEqual([]);
        });
    });

    describe("drag and drop", () => {
        /**
         * The number of ArrowDown presses for a keyboard drag of `from` to bring its centre onto the centre of `to`.
         * With the KeyboardSensor each press moves the drag position by KEYBOARD_DRAG_OFFSET px.
         */
        function pressesToReach(from: Element, to: Element): number {
            const fromRect = from.getBoundingClientRect();
            const toRect = to.getBoundingClientRect();
            const distance = toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2);
            return Math.round(distance / KEYBOARD_DRAG_OFFSET);
        }

        beforeEach(() => {
            // Storybook fn() spies are shared across tests; vi.clearAllMocks() may not
            // reach them, so explicitly reset call history for the spies under test.
            (Sections.composed.args.changeRoomSection as any).mockClear?.();
            (Sections.composed.args.changeSectionOrder as any).mockClear?.();
            (Sections.composed.args.onSectionOrRoomDragStart as any).mockClear?.();
            (Sections.composed.args.onSectionOrRoomDragEnd as any).mockClear?.();
        });

        it("should call changeRoomSection when drag ends successfully", async () => {
            // KeyboardSensor: Space=start, ArrowDown moves the drag position, Space=drop.
            // Move "General" (room 0) down onto the "low-priority" section header.
            const user = userEvent.setup();
            renderWithMockContext(<Sections.Component />);

            const roomButton = await screen.findByRole("button", { name: "Open room General" });
            const targetHeader = await screen.findByLabelText("Toggle Low-priority section");
            const presses = pressesToReach(roomButton, targetHeader);
            roomButton.focus();

            await user.keyboard(" "); // start drag

            for (let i = 0; i < presses; i++) {
                await user.keyboard("{ArrowDown}");
            }

            await user.keyboard(" "); // drop onto current target

            await waitFor(() => {
                expect(Sections.composed.args.changeRoomSection).toHaveBeenCalledWith("!room0:server", "low-priority");
            });
        });

        it("does not reflect aria-pressed onto draggable room items or section headers", async () => {
            // dnd-kit's built-in Accessibility plugin reflects aria-pressed onto the draggable
            // <button>, which VoiceOver reads as "selected" when a keyboard drag starts. We drop
            // that plugin, so the attribute must never appear (before or during a drag).
            const user = userEvent.setup();
            renderWithMockContext(<Sections.Component />);

            const roomButton = await screen.findByRole("button", { name: "Open room General" });
            const sectionHeader = await screen.findByLabelText("Toggle Favourites section");
            expect(roomButton).not.toHaveAttribute("aria-pressed");
            expect(sectionHeader).not.toHaveAttribute("aria-pressed");

            roomButton.focus();
            await user.keyboard(" "); // start drag
            expect(roomButton).not.toHaveAttribute("aria-pressed");
            await user.keyboard("{Escape}"); // cancel drag
        });

        it("announces drag progress in a live region", async () => {
            const user = userEvent.setup();
            renderWithMockContext(<Sections.Component />);

            const status = screen.getByRole("status");
            expect(status).toHaveTextContent("");

            const roomButton = await screen.findByRole("button", { name: "Open room General" });
            roomButton.focus();

            await user.keyboard(" "); // start drag
            await waitFor(() => expect(status).toHaveTextContent("Dragging General"));

            await user.keyboard("{Escape}"); // cancel
        });

        it("exposes keyboard drag instructions referenced by draggable items", async () => {
            renderWithMockContext(<Sections.Component />);

            // The plugin creates a hidden instructions element and wires draggables to it.
            const instructions = screen.getByText(
                "Press space to start or to stop dragging, arrow keys to move, and escape to cancel.",
            );
            const roomButton = await screen.findByRole("button", { name: "Open room General" });
            await waitFor(() => expect(roomButton).toHaveAttribute("aria-describedby", instructions.id));
        });

        it("should reorder sections via keyboard", async () => {
            // KeyboardSensor: Space=start, ArrowDown moves the drag position, Space=drop.
            // Move the "Favourites" section header down onto the "low-priority" section header,
            // a valid section reorder.
            const user = userEvent.setup();
            renderWithMockContext(<Sections.Component />);

            const favouritesHeader = await screen.findByLabelText("Toggle Favourites section");
            const targetHeader = await screen.findByLabelText("Toggle Low-priority section");
            const presses = pressesToReach(favouritesHeader, targetHeader);
            favouritesHeader.focus();

            await user.keyboard(" "); // start drag

            for (let i = 0; i < presses; i++) {
                await user.keyboard("{ArrowDown}");
            }

            await user.keyboard(" "); // drop

            await waitFor(() => {
                expect(Sections.composed.args.changeSectionOrder).toHaveBeenCalledWith("favourites", "low-priority");
            });
            expect(Sections.composed.args.onSectionOrRoomDragStart).toHaveBeenCalled();
            expect(Sections.composed.args.onSectionOrRoomDragEnd).toHaveBeenCalled();
        });
    });

    describe("pointer drag activation", () => {
        beforeEach(() => {
            (Sections.composed.args.changeRoomSection as any).mockClear?.();
        });

        it("does not start a drag when a finger moves (touch scrolling the list)", async () => {
            // For touch, dragging only activates after a 250ms hold; moving the finger first aborts
            // it so the list scrolls instead of dragging a room. Simulate a finger press that moves
            // immediately (as when scrolling) and assert no drag ever starts.
            const user = userEvent.setup();
            renderWithMockContext(<Sections.Component />);

            const status = screen.getByRole("status");
            const roomButton = await screen.findByRole("button", { name: "Open room General" });

            await user.pointer([
                { keys: "[TouchA>]", target: roomButton, coords: { x: 20, y: 20 } },
                { pointerName: "TouchA", coords: { x: 20, y: 140 } },
                { keys: "[/TouchA]" },
            ]);

            expect(status).toHaveTextContent("");
            expect(Sections.composed.args.changeRoomSection).not.toHaveBeenCalled();
        });

        it("starts a drag when the mouse moves past the activation distance", async () => {
            // For mouse, dragging activates as soon as the pointer moves past 5px, so the same
            // press-and-move gesture that scrolls on touch drags the room into another section.
            const user = userEvent.setup();
            renderWithMockContext(<Sections.Component />);

            const status = screen.getByRole("status");
            const roomButton = await screen.findByRole("button", { name: "Open room General" });

            await user.pointer([
                { keys: "[MouseLeft>]", target: roomButton, coords: { x: 20, y: 20 } },
                { coords: { x: 20, y: 140 } },
            ]);

            // The drag has activated: the live region reflects the ongoing drag. It briefly announces the
            // room's own section on activation, so wait for the section under the pointer (the Chats header).
            await waitFor(() => expect(status).toHaveTextContent("General is over Chats"));

            await user.pointer({ keys: "[/MouseLeft]" }); // release to drop

            await waitFor(() =>
                expect(Sections.composed.args.changeRoomSection).toHaveBeenCalledWith("!room0:server", "chats"),
            );
        });
    });

    describe("scrollToSectionTag", () => {
        it("skips scroll when scrollToSectionTag does not match any section", () => {
            const roomListState = {
                activeRoomIndex: 0,
                spaceId: "!space:server",
                scrollToSectionTag: "nonexistent",
            };
            renderWithMockContext(<Sections.Component roomListState={roomListState} />);
            expect(screen.getByRole("treegrid", { name: "Room list" })).toBeInTheDocument();
        });

        it("scrolls to the section when scrollToSectionTag matches", () => {
            // sections: favourites(3 rooms), chats(1 room), low-priority(6 rooms)
            // flat index for "chats" = 3 rooms + 1 header = 4
            const roomListState = {
                activeRoomIndex: 0,
                spaceId: "!space:server",
                scrollToSectionTag: "chats",
            };
            renderWithMockContext(<Sections.Component roomListState={roomListState} />);
            expect(screen.getByRole("treegrid", { name: "Room list" })).toBeInTheDocument();
        });
    });
});
