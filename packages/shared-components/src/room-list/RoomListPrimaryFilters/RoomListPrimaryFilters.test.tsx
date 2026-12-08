/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { act, render, screen } from "@test-utils";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";

import {
    Default,
    PeopleSelected,
    NoFilters,
    NarrowContainer,
    NarrowWithActiveWrappingFilter,
} from "./RoomListPrimaryFilters.stories";

describe("<RoomListPrimaryFilters /> stories", () => {
    describe("snapshots", () => {
        it("renders Default story", () => {
            const { container } = render(<Default.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders PeopleSelected story", () => {
            const { container } = render(<PeopleSelected.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders NoFilters story", () => {
            const { container } = render(<NoFilters.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders NarrowContainer story", () => {
            const { container } = render(<NarrowContainer.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders NarrowWithActiveWrappingFilter story", () => {
            const { container } = render(<NarrowWithActiveWrappingFilter.Component />);
            expect(container).toMatchSnapshot();
        });
    });

    describe("behavior", () => {
        it("should call onToggleFilter when a filter is clicked", async () => {
            const user = userEvent.setup();
            render(<Default.Component />);

            await user.click(screen.getByRole("option", { name: "People" }));

            expect(Default.composed.args.onToggleFilter).toHaveBeenCalled();
        });
    });

    describe("resize behavior", () => {
        let resizeCallback: ResizeObserverCallback;

        beforeEach(() => {
            globalThis.ResizeObserver = class MockResizeObserver {
                public constructor(callback: ResizeObserverCallback) {
                    resizeCallback = callback;
                }
                public observe = vi.fn();
                public unobserve = vi.fn();
                public disconnect = vi.fn();
            } as unknown as typeof ResizeObserver;
        });

        function mockFiltersNotWrapping(): void {
            vi.spyOn(screen.getByText("People"), "offsetLeft", "get").mockReturnValue(0);
            vi.spyOn(screen.getByText("Rooms"), "offsetLeft", "get").mockReturnValue(30);
            vi.spyOn(screen.getByText("Unread"), "offsetLeft", "get").mockReturnValue(60);

            const listbox = screen.getByRole("listbox", { name: "Room list filters" });
            act(() => resizeCallback([{ target: listbox } as any], {} as ResizeObserver));
        }

        function mockUnreadWrapping(): void {
            vi.spyOn(screen.getByText("People"), "offsetLeft", "get").mockReturnValue(0);
            vi.spyOn(screen.getByText("Rooms"), "offsetLeft", "get").mockReturnValue(30);
            vi.spyOn(screen.getByText("Unread"), "offsetLeft", "get").mockReturnValue(0);

            const listbox = screen.getByRole("listbox", { name: "Room list filters" });
            act(() => resizeCallback([{ target: listbox } as any], {} as ResizeObserver));
        }

        it("should hide wrapping filters and show chevron", () => {
            render(<NarrowContainer.Component />);
            mockUnreadWrapping();

            expect(screen.queryByRole("option", { name: "Unreads" })).toBeNull();
            expect(screen.getByRole("button", { name: "Expand filter list" })).toBeInTheDocument();
        });

        it("should expand and collapse filter list with chevron button", async () => {
            const user = userEvent.setup();
            render(<NarrowContainer.Component />);
            mockUnreadWrapping();

            expect(screen.queryByRole("option", { name: "Unread" })).toBeNull();

            await user.click(screen.getByRole("button", { name: "Expand filter list" }));
            expect(screen.getByRole("option", { name: "Unread" })).toBeVisible();

            await user.click(screen.getByRole("button", { name: "Collapse filter list" }));
            expect(screen.queryByRole("option", { name: "Unread" })).toBeNull();
        });

        it("should move active filter to front when collapsed and wrapping", () => {
            render(<NarrowWithActiveWrappingFilter.Component />);
            mockUnreadWrapping();

            const listbox = screen.getByRole("listbox", { name: "Room list filters" });
            expect(listbox.children[0]).toBe(screen.getByRole("option", { name: "Unread" }));
        });

        it("should restore original filter order when expanded", async () => {
            const user = userEvent.setup();
            render(<NarrowWithActiveWrappingFilter.Component />);
            mockUnreadWrapping();

            await user.click(screen.getByRole("button", { name: "Expand filter list" }));

            const listbox = screen.getByRole("listbox", { name: "Room list filters" });
            expect(listbox.children[0]).toBe(screen.getByRole("option", { name: "People" }));
        });

        it("should handle resize from non-wrapping to wrapping", () => {
            render(<NarrowContainer.Component />);
            mockFiltersNotWrapping();

            expect(screen.queryByRole("button", { name: "Expand filter list" })).toBeNull();

            mockUnreadWrapping();
            expect(screen.getByRole("button", { name: "Expand filter list" })).toBeInTheDocument();
        });
    });
});
