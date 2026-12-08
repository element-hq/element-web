/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, vi, type Mock } from "vitest";
import { EventType, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { mkEvent, mkMessage } from "test-utils";

import {
    MULTI_SELECT_EVENT_LIMIT,
    MultiSelect,
    MultiSelectAction,
    MultiSelectEvent,
    type MultiSelectHooks,
    type MultiSelectStartOptions,
} from "./MultiSelect";

const roomId = "!room:example.org";
const user = "@alice:example.org";

describe("MultiSelect", () => {
    let hooks: { onStarting: Mock<MultiSelectHooks["onStarting"]>; onDisposed: Mock<MultiSelectHooks["onDisposed"]> };
    let multiSelect: MultiSelect;
    let events: MatrixEvent[];

    const makeEvent = (ts = 0): MatrixEvent => mkMessage({ event: true, room: roomId, user, ts });

    // Stands in for the owner's timeline order.
    const byTimestamp = (a: MatrixEvent, b: MatrixEvent): number => a.getTs() - b.getTs();

    const startOptions = (overrides: Partial<MultiSelectStartOptions> = {}): MultiSelectStartOptions => ({
        action: MultiSelectAction.Forward,
        compareEvents: byTimestamp,
        initialEvent: events[0],
        ...overrides,
    });

    beforeEach(() => {
        hooks = { onStarting: vi.fn(), onDisposed: vi.fn() };
        multiSelect = new MultiSelect(hooks);
        events = Array.from({ length: 12 }, (_, i) => makeEvent(i));
    });

    describe("starting and stopping", () => {
        it("starts with the initial event selected", () => {
            multiSelect.start(startOptions());

            expect(multiSelect.isActive).toBe(true);
            expect(multiSelect.currentAction).toBe(MultiSelectAction.Forward);
            expect(multiSelect.count).toBe(1);
            expect(multiSelect.isSelected(events[0].getId()!)).toBe(true);
        });

        it("tells the store before it starts", () => {
            hooks.onStarting.mockImplementation(() => {
                // The store runs before this instance's own selection exists.
                expect(multiSelect.isActive).toBe(false);
            });

            multiSelect.start(startOptions());

            expect(hooks.onStarting).toHaveBeenCalledWith(multiSelect);
        });

        it("emits one update when started", () => {
            const onUpdate = vi.fn();
            multiSelect.on(MultiSelectEvent.Update, onUpdate);

            multiSelect.start(startOptions());

            expect(onUpdate).toHaveBeenCalledTimes(1);
        });

        it("starts with nothing selected if the initial event is not eligible", () => {
            const sticker = mkEvent({ event: true, type: EventType.Sticker, room: roomId, user, content: {} });
            multiSelect.start(startOptions({ initialEvent: sticker }));

            expect(multiSelect.isActive).toBe(true);
            expect(multiSelect.count).toBe(0);
        });

        it("replaces its own selection when started again", () => {
            multiSelect.start(startOptions());
            const onOldWatcher = vi.fn();
            multiSelect.watchEvent(events[0].getId()!, onOldWatcher);

            multiSelect.start(startOptions({ initialEvent: events[1] }));

            expect(onOldWatcher).toHaveBeenCalledWith(false);
            expect(multiSelect.isSelected(events[0].getId()!)).toBe(false);
            expect(multiSelect.isSelected(events[1].getId()!)).toBe(true);
        });

        it("emits an update and tells watchers when stopped", () => {
            multiSelect.start(startOptions());
            const onUpdate = vi.fn();
            const onWatcher = vi.fn();
            multiSelect.on(MultiSelectEvent.Update, onUpdate);
            multiSelect.watchEvent(events[0].getId()!, onWatcher);

            multiSelect.stop();

            expect(multiSelect.isActive).toBe(false);
            expect(multiSelect.count).toBe(0);
            expect(onUpdate).toHaveBeenCalledTimes(1);
            expect(onWatcher).toHaveBeenCalledWith(false);
        });

        it("does nothing when stopped while not selecting", () => {
            const onUpdate = vi.fn();
            multiSelect.on(MultiSelectEvent.Update, onUpdate);

            multiSelect.stop();

            expect(onUpdate).not.toHaveBeenCalled();
        });
    });

    describe("dispose", () => {
        it("stops, tells the store once and can't be started again", () => {
            multiSelect.start(startOptions());

            multiSelect.dispose();
            multiSelect.dispose();

            expect(multiSelect.isActive).toBe(false);
            expect(hooks.onDisposed).toHaveBeenCalledTimes(1);
            expect(hooks.onDisposed).toHaveBeenCalledWith(multiSelect);
            expect(() => multiSelect.start(startOptions())).toThrow();
        });

        it("drops listeners and watchers without telling them the selection stopped", () => {
            multiSelect.start(startOptions());
            const onUpdate = vi.fn();
            const onWatcher = vi.fn();
            multiSelect.on(MultiSelectEvent.Update, onUpdate);
            // Watches the initial event, which is selected, so clearing the selection would tell this watcher.
            multiSelect.watchEvent(events[0].getId()!, onWatcher);

            multiSelect.dispose();

            expect(multiSelect.listenerCount(MultiSelectEvent.Update)).toBe(0);
            expect(onUpdate).not.toHaveBeenCalled();
            expect(onWatcher).not.toHaveBeenCalled();
        });
    });

    describe("selecting", () => {
        beforeEach(() => {
            multiSelect.start(startOptions());
        });

        it("selects and deselects events that are not next to each other", () => {
            expect(multiSelect.select(events[5])).toBe(true);
            expect(multiSelect.count).toBe(2);
            expect(multiSelect.unselect(events[5].getId()!)).toBe(true);
            expect(multiSelect.count).toBe(1);
            expect(multiSelect.unselect(events[5].getId()!)).toBe(false);
        });

        it("reports an already selected event as selected without emitting an update", () => {
            const onUpdate = vi.fn();
            multiSelect.on(MultiSelectEvent.Update, onUpdate);

            expect(multiSelect.select(events[0])).toBe(true);
            expect(multiSelect.count).toBe(1);
            expect(onUpdate).not.toHaveBeenCalled();
        });

        it("toggles", () => {
            multiSelect.toggle(events[3]);
            expect(multiSelect.isSelected(events[3].getId()!)).toBe(true);

            multiSelect.toggle(events[3]);
            expect(multiSelect.isSelected(events[3].getId()!)).toBe(false);
        });

        it("keeps selecting when everything is deselected", () => {
            multiSelect.unselect(events[0].getId()!);

            expect(multiSelect.isActive).toBe(true);
            expect(multiSelect.count).toBe(0);
        });

        it("notifies only the watchers of the event that changed", () => {
            const onChanged = vi.fn();
            const onOther = vi.fn();
            multiSelect.watchEvent(events[2].getId()!, onChanged);
            multiSelect.watchEvent(events[3].getId()!, onOther);

            multiSelect.select(events[2]);
            multiSelect.unselect(events[2].getId()!);

            expect(onChanged.mock.calls).toEqual([[true], [false]]);
            expect(onOther).not.toHaveBeenCalled();
        });

        it("stops notifying a watcher once it unwatches", () => {
            const onWatcher = vi.fn();
            const unwatch = multiSelect.watchEvent(events[2].getId()!, onWatcher);

            unwatch();
            multiSelect.select(events[2]);

            expect(onWatcher).not.toHaveBeenCalled();
        });

        it("refuses events that are not eligible", () => {
            const sticker = mkEvent({ event: true, type: EventType.Sticker, room: roomId, user, content: {} });
            const onLimit = vi.fn();
            multiSelect.on(MultiSelectEvent.LimitReached, onLimit);

            expect(multiSelect.select(sticker)).toBe(false);
            expect(multiSelect.isSelectable(sticker)).toBe(false);
            expect(multiSelect.isSelectable(events[1])).toBe(true);
            expect(multiSelect.count).toBe(1);
            expect(onLimit).not.toHaveBeenCalled();
        });

        describe(`at ${MULTI_SELECT_EVENT_LIMIT} events`, () => {
            let onUpdate: Mock<() => void>;
            let onLimit: Mock<() => void>;

            beforeEach(() => {
                for (const event of events.slice(1, MULTI_SELECT_EVENT_LIMIT)) {
                    expect(multiSelect.select(event)).toBe(true);
                }
                onUpdate = vi.fn();
                onLimit = vi.fn();
                multiSelect.on(MultiSelectEvent.Update, onUpdate);
                multiSelect.on(MultiSelectEvent.LimitReached, onLimit);
            });

            it("refuses another event and emits the limit event", () => {
                expect(multiSelect.select(events[MULTI_SELECT_EVENT_LIMIT])).toBe(false);
                expect(multiSelect.count).toBe(MULTI_SELECT_EVENT_LIMIT);
                expect(onLimit).toHaveBeenCalledTimes(1);
                expect(onUpdate).not.toHaveBeenCalled();
            });

            it("emits the limit event when toggling another event", () => {
                multiSelect.toggle(events[MULTI_SELECT_EVENT_LIMIT]);

                expect(multiSelect.isSelected(events[MULTI_SELECT_EVENT_LIMIT].getId()!)).toBe(false);
                expect(onLimit).toHaveBeenCalledTimes(1);
            });

            it("still reports an already selected event as selected", () => {
                expect(multiSelect.select(events[3])).toBe(true);
                expect(onLimit).not.toHaveBeenCalled();
            });

            it("still deselects by toggling", () => {
                multiSelect.toggle(events[3]);

                expect(multiSelect.count).toBe(MULTI_SELECT_EVENT_LIMIT - 1);
                expect(onLimit).not.toHaveBeenCalled();
            });
        });

        it("refuses to select once stopped", () => {
            multiSelect.stop();

            expect(multiSelect.select(events[1])).toBe(false);
        });
    });

    describe("getEvents", () => {
        it("sorts with the owner's order, not the order the events were selected", () => {
            multiSelect.start(startOptions({ initialEvent: events[7] }));
            multiSelect.select(events[2]);
            multiSelect.select(events[9]);
            multiSelect.select(events[4]);

            expect(multiSelect.getEvents()).toEqual([events[2], events[4], events[7], events[9]]);
        });

        it("uses the comparator the selection was started with", () => {
            const newestFirst = vi.fn((a: MatrixEvent, b: MatrixEvent) => b.getTs() - a.getTs());
            multiSelect.start(startOptions({ initialEvent: events[2], compareEvents: newestFirst }));
            multiSelect.select(events[5]);

            expect(multiSelect.getEvents()).toEqual([events[5], events[2]]);
            expect(newestFirst).toHaveBeenCalled();
        });

        it("is empty when not selecting", () => {
            expect(multiSelect.getEvents()).toEqual([]);
        });
    });

    describe("onEventDeleted", () => {
        beforeEach(() => {
            multiSelect.start(startOptions());
            multiSelect.select(events[1]);
        });

        it("deselects a selected event that was deleted", () => {
            multiSelect.onEventDeleted(events[1].getId()!);

            expect(multiSelect.isSelected(events[1].getId()!)).toBe(false);
            expect(multiSelect.count).toBe(1);
        });

        it("ignores deletions of events that aren't selected", () => {
            const onUpdate = vi.fn();
            multiSelect.on(MultiSelectEvent.Update, onUpdate);

            multiSelect.onEventDeleted(events[2].getId()!);

            expect(multiSelect.count).toBe(2);
            expect(onUpdate).not.toHaveBeenCalled();
        });
    });
});
