/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { type JSX, useEffect, useReducer } from "react";
import { createPortal } from "react-dom";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import { EventType, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { EventTileView } from "@element-hq/web-shared-components";
import { mkEvent, mkMessage } from "test-utils";

import { MultiSelectKeyboardNavigation } from "./MultiSelectKeyboardNavigation";
import { MultiSelectContext, useMultiSelectContext } from "../../contexts/MultiSelectContext";
import { MULTI_SELECT_EVENT_LIMIT, MultiSelect, MultiSelectAction, MultiSelectEvent } from "../../models/MultiSelect";

const roomId = "!room:example.org";
const user = "@alice:example.org";

/** Stands in for the timeline's scroll panel, which scrolls messages into view. */
const scrollIntoView = vi.fn<(node: HTMLElement) => void>();
/** Called each time the list is rendered, which in the app rebuilds every message in the timeline. */
const onRenderList = vi.fn();

/** A message tile that re-renders when its own selection state changes, as `EventTile` does. */
function Tile({ event }: { event: MatrixEvent }): JSX.Element {
    const instance = useMultiSelectContext()?.instance ?? null;
    const eventId = event.getId()!;
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    useEffect(() => instance?.watchEvent(eventId, rerender), [instance, eventId]);

    const selection = instance && {
        selectable: instance.isSelectable(event),
        selected: instance.isSelected(eventId),
        centered: false,
    };
    return (
        <EventTileView
            root={{
                id: `line-${eventId}`,
                eventId,
                shape: "Room",
                state: { isOwnEvent: false, hasReply: false },
                selection: selection ?? undefined,
            }}
            slots={{ body: event.getContent().body ?? event.getType() }}
        />
    );
}

/**
 * A timeline of tiles, with buttons in the list that aren't messages, as a date separator and a summary have, and a
 * button on each side of the list. Strict mode is on, as in development, where it runs reducers and effects twice.
 * With `popup`, the date separator has a menu open, which is rendered outside the list as the "Jump to date" one is.
 */
function Timeline({
    events,
    instance,
    popup = false,
}: {
    events: MatrixEvent[];
    instance: MultiSelect | null;
    popup?: boolean;
}): JSX.Element {
    return (
        <React.StrictMode>
            <MultiSelectContext.Provider value={{ instance, startSelection: vi.fn() }}>
                <button>Before</button>
                <MultiSelectKeyboardNavigation events={events} scrollIntoView={scrollIntoView}>
                    {(extraAttributes) => {
                        onRenderList();
                        return (
                            <ol data-testid="list" {...extraAttributes}>
                                <li>
                                    <button>Jump to date</button>
                                    {popup &&
                                        createPortal(
                                            <div role="menu">
                                                <button role="menuitem">Today</button>
                                                <button role="menuitem">Last week</button>
                                                <input aria-label="Date" />
                                            </div>,
                                            document.body,
                                        )}
                                </li>
                                {events.map((event) => (
                                    <Tile key={event.getId()} event={event} />
                                ))}
                                <li>
                                    <button>Expand</button>
                                </li>
                            </ol>
                        );
                    }}
                </MultiSelectKeyboardNavigation>
                {/* As the selection bar's, removed when the selection ends. */}
                {instance && <button>Cancel</button>}
                <button>After</button>
            </MultiSelectContext.Provider>
        </React.StrictMode>
    );
}

describe("MultiSelectKeyboardNavigation", () => {
    let events: MatrixEvent[];
    let instance: MultiSelect;

    // happy-dom doesn't lay out, so every element would count as hidden to the roving group.
    const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent");
    beforeAll(() => {
        Object.defineProperty(HTMLElement.prototype, "offsetParent", {
            configurable: true,
            get() {
                return this.parentNode;
            },
        });
    });
    afterAll(() => {
        if (offsetParent) Object.defineProperty(HTMLElement.prototype, "offsetParent", offsetParent);
    });

    const message = (i: number): MatrixEvent =>
        mkMessage({ event: true, room: roomId, user, ts: i, msg: `Message ${i}` });
    const sticker = (): MatrixEvent =>
        mkEvent({ event: true, type: EventType.Sticker, room: roomId, user, content: {} });

    const button = (name: string): HTMLElement => screen.getByRole("button", { name });

    /** Move focus into the list from a button outside it, landing on the first stop in the list, as Tab does. */
    const tabIntoList = (from: string): void => {
        act(() => button(from).focus());
        // what-input sees the key, so the app knows the focus that follows comes from the keyboard.
        fireEvent.keyDown(button(from), { key: "Tab" });
        act(() => button(from === "Before" ? "Jump to date" : "Expand").focus());
    };

    const tile = (event: MatrixEvent): HTMLElement =>
        screen.getAllByTestId("event-tile").find((el) => el.dataset.eventId === event.getId())!;

    /** Start selecting from an event, as choosing Forward does. */
    const startSelecting = (initialEvent: MatrixEvent): MultiSelect => {
        const created = MultiSelect.create();
        created.start({
            action: MultiSelectAction.Forward,
            compareEvents: (a, b) => a.getTs() - b.getTs(),
            initialEvent,
        });
        return created;
    };

    /** Render the timeline while it is selecting from an event, and move focus as starting a selection does. */
    const renderSelecting = (initialEvent: MatrixEvent, popup = false): ReturnType<typeof render> => {
        const result = render(<Timeline events={events} instance={null} popup={popup} />);
        instance = startSelecting(initialEvent);
        result.rerender(<Timeline events={events} instance={instance} popup={popup} />);
        return result;
    };

    beforeEach(() => {
        events = [message(0), message(1), sticker(), message(3)];
        scrollIntoView.mockClear();
        onRenderList.mockClear();
    });

    describe("while not selecting", () => {
        it("leaves the list as a plain list", () => {
            render(<Timeline events={events} instance={null} />);

            const list = screen.getByTestId("list");
            expect(list).not.toHaveAttribute("role");
            expect(screen.queryByRole("option")).toBeNull();
        });

        it("leaves the arrow keys alone", () => {
            render(<Timeline events={events} instance={null} />);
            act(() => tile(events[0]).focus());

            const keyDown = fireEvent.keyDown(tile(events[0]), { key: "ArrowDown" });

            expect(keyDown).toBe(true);
            expect(tile(events[0])).toHaveFocus();
        });

        it("leaves focus entering the list where it goes", () => {
            render(<Timeline events={events} instance={null} />);
            act(() => button("Before").focus());

            act(() => button("Jump to date").focus());

            expect(button("Jump to date")).toHaveFocus();
        });
    });

    describe("while selecting", () => {
        it("makes the list a labelled list where several messages can be selected", () => {
            renderSelecting(events[1]);

            const list = screen.getByRole("listbox", { name: "Select messages to forward" });
            expect(list).toHaveAttribute("aria-multiselectable", "true");
            expect(list).toHaveAttribute("aria-live", "off");
        });

        it("moves focus to the message the selection started from, and makes it the Tab stop", () => {
            renderSelecting(events[1]);

            expect(tile(events[1])).toHaveFocus();
            expect(tile(events[1])).toHaveAttribute("tabindex", "0");
            expect(tile(events[0])).toHaveAttribute("tabindex", "-1");
            // The message is already on screen, as its Forward button was just used.
            expect(scrollIntoView).not.toHaveBeenCalled();
        });

        it("moves focus that enters the list to the message the selection started from", () => {
            renderSelecting(events[1]);

            tabIntoList("Before");

            expect(tile(events[1])).toHaveFocus();
        });

        it("moves focus that enters the list to the message that last had it", () => {
            renderSelecting(events[1]);
            fireEvent.keyDown(tile(events[1]), { key: "ArrowDown" });
            fireEvent.keyDown(tile(events[2]), { key: "ArrowDown" });

            tabIntoList("After");

            expect(tile(events[3])).toHaveFocus();
        });

        it("lets focus move from a message to another button in the list", () => {
            renderSelecting(events[1]);

            act(() => button("Expand").focus());

            expect(button("Expand")).toHaveFocus();
        });

        it("leaves focus on a button in the list that was clicked", () => {
            renderSelecting(events[1]);
            act(() => button("Before").focus());

            fireEvent.pointerDown(button("Jump to date"), { pointerType: "mouse" });
            act(() => button("Jump to date").focus());

            expect(button("Jump to date")).toHaveFocus();

            // Once the keyboard is used again, focus entering the list moves to the message again.
            tabIntoList("Before");
            expect(tile(events[1])).toHaveFocus();
        });

        it("leaves keys and focus in a popup opened from the list to the popup", () => {
            renderSelecting(events[1], true);
            const menuItem = (name: string): HTMLElement => screen.getByRole("menuitem", { name });
            act(() => menuItem("Today").focus());
            // what-input sees the key, so the focus that follows counts as moved by the keyboard.
            fireEvent.keyDown(menuItem("Today"), { key: "ArrowDown" });

            act(() => menuItem("Last week").focus());
            expect(menuItem("Last week")).toHaveFocus();

            expect(fireEvent.keyDown(menuItem("Last week"), { key: "ArrowUp" })).toBe(true);
            expect(fireEvent.keyDown(menuItem("Last week"), { key: "Escape" })).toBe(true);
            const date = screen.getByRole("textbox", { name: "Date" });
            act(() => date.focus());
            expect(fireEvent.keyDown(date, { key: "ArrowDown", shiftKey: true })).toBe(true);

            expect(date).toHaveFocus();
            expect(instance.isActive).toBe(true);
            expect(instance.isSelected(events[1].getId()!)).toBe(true);
            expect(instance.isSelected(events[3].getId()!)).toBe(false);
            expect(scrollIntoView).not.toHaveBeenCalled();
        });

        it("moves focus between messages with Up and Down, including messages that can't be selected", () => {
            renderSelecting(events[1]);

            fireEvent.keyDown(tile(events[1]), { key: "ArrowDown" });
            expect(tile(events[2])).toHaveFocus();

            fireEvent.keyDown(tile(events[2]), { key: "ArrowUp" });
            fireEvent.keyDown(tile(events[1]), { key: "ArrowUp" });
            expect(tile(events[0])).toHaveFocus();
        });

        it("doesn't render the list again when focus moves between messages", () => {
            renderSelecting(events[1]);
            onRenderList.mockClear();

            fireEvent.keyDown(tile(events[1]), { key: "ArrowDown" });
            fireEvent.keyDown(tile(events[2]), { key: "ArrowDown", shiftKey: true });

            expect(tile(events[3])).toHaveFocus();
            // The messages still update their own Tab stop.
            expect(tile(events[3])).toHaveAttribute("tabindex", "0");
            expect(tile(events[1])).toHaveAttribute("tabindex", "-1");
            expect(onRenderList).not.toHaveBeenCalled();
        });

        it("scrolls the timeline to the message that a key moves focus to", () => {
            renderSelecting(events[1]);

            fireEvent.keyDown(tile(events[1]), { key: "ArrowUp" });
            expect(scrollIntoView).toHaveBeenLastCalledWith(tile(events[0]));

            fireEvent.keyDown(tile(events[0]), { key: "ArrowDown", shiftKey: true });
            expect(scrollIntoView).toHaveBeenLastCalledWith(tile(events[1]));
            expect(scrollIntoView).toHaveBeenCalledTimes(2);
        });

        it("doesn't scroll the timeline when a key leaves focus where it is", () => {
            renderSelecting(events[3]);

            fireEvent.keyDown(tile(events[3]), { key: "ArrowDown", shiftKey: true });
            fireEvent.keyDown(tile(events[3]), { key: " " });

            expect(scrollIntoView).not.toHaveBeenCalled();
        });

        it("selects and deselects the focused message with Space", () => {
            renderSelecting(events[1]);
            act(() => tile(events[0]).focus());

            const keyDown = fireEvent.keyDown(tile(events[0]), { key: " " });
            expect(keyDown).toBe(false);
            expect(instance.isSelected(events[0].getId()!)).toBe(true);
            expect(tile(events[0])).toHaveAttribute("aria-selected", "true");

            fireEvent.keyDown(tile(events[0]), { key: " " });
            expect(instance.isSelected(events[0].getId()!)).toBe(false);
        });

        it("does nothing with Space on a message that can't be selected", () => {
            renderSelecting(events[1]);
            act(() => tile(events[2]).focus());

            fireEvent.keyDown(tile(events[2]), { key: " " });

            expect(instance.count).toBe(1);
        });

        it("doesn't let Space reach the rest of the app, which would move focus to the composer", () => {
            const onKeyDown = vi.fn();
            document.addEventListener("keydown", onKeyDown);
            renderSelecting(events[1]);

            fireEvent.keyDown(tile(events[1]), { key: " " });

            expect(onKeyDown).not.toHaveBeenCalled();
            document.removeEventListener("keydown", onKeyDown);
        });

        it("leaves Space alone on a button in the list that isn't a message", () => {
            renderSelecting(events[1]);
            const keyDown = fireEvent.keyDown(button("Expand"), { key: " " });

            expect(keyDown).toBe(true);
        });

        it("extends the selection with Shift+Down and Shift+Up, skipping messages that can't be selected", () => {
            renderSelecting(events[1]);

            fireEvent.keyDown(tile(events[1]), { key: "ArrowDown", shiftKey: true });
            // The sticker can't be selected, so focus moves past it.
            expect(tile(events[3])).toHaveFocus();
            expect(tile(events[3])).toHaveAttribute("tabindex", "0");
            expect(instance.isSelected(events[3].getId()!)).toBe(true);
            expect(instance.isSelected(events[2].getId()!)).toBe(false);

            fireEvent.keyDown(tile(events[3]), { key: "ArrowUp", shiftKey: true });
            fireEvent.keyDown(tile(events[1]), { key: "ArrowUp", shiftKey: true });
            expect(tile(events[0])).toHaveFocus();
            expect(instance.count).toBe(3);
        });

        it("selects the focused message too when extending from one that isn't selected", () => {
            renderSelecting(events[3]);
            // Move to the first message without selecting anything on the way.
            fireEvent.keyDown(tile(events[3]), { key: "ArrowUp" });
            fireEvent.keyDown(tile(events[2]), { key: "ArrowUp" });
            fireEvent.keyDown(tile(events[1]), { key: "ArrowUp" });
            expect(instance.isSelected(events[0].getId()!)).toBe(false);

            fireEvent.keyDown(tile(events[0]), { key: "ArrowDown", shiftKey: true });

            expect(instance.isSelected(events[0].getId()!)).toBe(true);
            expect(instance.isSelected(events[1].getId()!)).toBe(true);
            expect(tile(events[1])).toHaveFocus();
        });

        it("stays on the focused message when the selection is full before it", () => {
            events = Array.from({ length: MULTI_SELECT_EVENT_LIMIT + 2 }, (_, i) => message(i));
            renderSelecting(events[0]);
            events.slice(1, MULTI_SELECT_EVENT_LIMIT).forEach((event) => instance.select(event));
            const unselected = events[MULTI_SELECT_EVENT_LIMIT];
            act(() => tile(unselected).focus());
            const onLimitReached = vi.fn();
            instance.on(MultiSelectEvent.LimitReached, onLimitReached);

            fireEvent.keyDown(tile(unselected), { key: "ArrowDown", shiftKey: true });

            expect(instance.isSelected(unselected.getId()!)).toBe(false);
            expect(tile(unselected)).toHaveFocus();
            expect(onLimitReached).toHaveBeenCalledOnce();
        });

        it("stays put with Shift+arrow when there is no message to extend to", () => {
            renderSelecting(events[3]);

            fireEvent.keyDown(tile(events[3]), { key: "ArrowDown", shiftKey: true });

            expect(tile(events[3])).toHaveFocus();
        });

        it("stops at the limit with Shift+arrow and says so", () => {
            events = Array.from({ length: MULTI_SELECT_EVENT_LIMIT + 1 }, (_, i) => message(i));
            renderSelecting(events[0]);
            const onLimitReached = vi.fn();
            instance.on(MultiSelectEvent.LimitReached, onLimitReached);

            for (let i = 0; i < MULTI_SELECT_EVENT_LIMIT; i++) {
                fireEvent.keyDown(document.activeElement!, { key: "ArrowDown", shiftKey: true });
            }

            const last = events[MULTI_SELECT_EVENT_LIMIT - 1];
            expect(instance.count).toBe(MULTI_SELECT_EVENT_LIMIT);
            expect(tile(last)).toHaveFocus();
            expect(onLimitReached).toHaveBeenCalledOnce();
        });

        it("stops selecting with Escape and returns focus to the message the selection started from", () => {
            const { rerender } = renderSelecting(events[1]);
            act(() => tile(events[3]).focus());

            fireEvent.keyDown(tile(events[3]), { key: "Escape" });
            // The owner drops the stopped instance.
            rerender(<Timeline events={events} instance={null} />);

            expect(instance.isActive).toBe(false);
            expect(tile(events[1])).toHaveFocus();
            expect(screen.queryByRole("listbox")).toBeNull();
            expect(scrollIntoView).not.toHaveBeenCalled();
        });

        it("returns focus to the message the selection started from when the button that had it goes", async () => {
            const { rerender } = renderSelecting(events[1]);
            fireEvent.keyDown(tile(events[1]), { key: "ArrowDown" });
            fireEvent.keyDown(tile(events[2]), { key: "ArrowDown" });
            act(() => button("Cancel").focus());

            act(() => instance.stop());
            rerender(<Timeline events={events} instance={null} />);
            // Let the roving group finish handling the messages that left it.
            await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

            expect(tile(events[1])).toHaveFocus();
        });

        it("leaves focus where it is when the selection ends with focus elsewhere", async () => {
            const { rerender } = renderSelecting(events[1]);
            act(() => button("After").focus());

            act(() => instance.stop());
            rerender(<Timeline events={events} instance={null} />);
            await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

            expect(button("After")).toHaveFocus();
        });

        it("returns focus to the message that last had it on Escape if the one the selection started from is gone", () => {
            const { rerender } = renderSelecting(events[1]);
            fireEvent.keyDown(tile(events[1]), { key: "ArrowUp" });
            events = events.filter((event) => event !== events[1]);
            rerender(<Timeline events={events} instance={instance} />);
            // Escape from a button in the list, so focus has to move to reach the message.
            act(() => button("Expand").focus());

            fireEvent.keyDown(button("Expand"), { key: "Escape" });

            expect(instance.isActive).toBe(false);
            expect(tile(events[0])).toHaveFocus();
        });

        it("returns focus to the message that last had it when the button that had it goes and the one the selection started from is gone", async () => {
            const { rerender } = renderSelecting(events[1]);
            fireEvent.keyDown(tile(events[1]), { key: "ArrowDown" });
            events = events.filter((event) => event !== events[1]);
            rerender(<Timeline events={events} instance={instance} />);
            act(() => button("Cancel").focus());

            act(() => instance.stop());
            rerender(<Timeline events={events} instance={null} />);
            await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

            // The sticker, which followed the message the selection started from.
            expect(tile(events[1])).toHaveFocus();
        });

        it("moves focus once per selection, not every time the tiles change", () => {
            const { rerender } = renderSelecting(events[1]);
            act(() => tile(events[3]).focus());

            events = [...events, message(4)];
            rerender(<Timeline events={events} instance={instance} />);

            expect(tile(events[3])).toHaveFocus();
        });
    });
});
