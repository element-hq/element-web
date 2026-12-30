/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, vi, type Mock } from "vitest";
import { EventType, type MatrixEvent, MatrixEventEvent, type Room } from "matrix-js-sdk/src/matrix";
import { mkEvent, mkMessage } from "test-utils";

import {
    MULTI_SELECT_EVENT_LIMIT,
    MultiSelect,
    MultiSelectAction,
    MultiSelectEvent,
    type MultiSelectStartOptions,
} from "./MultiSelect";

const roomId = "!room:example.org";
const user = "@alice:example.org";

describe("MultiSelect", () => {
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
        multiSelect = MultiSelect.create();
        events = Array.from({ length: 12 }, (_, i) => makeEvent(i));
    });

    describe("create", () => {
        const start = (initialEvent: MatrixEvent): MultiSelect => {
            const instance = MultiSelect.create();
            instance.start(startOptions({ initialEvent }));
            return instance;
        };

        it("returns a fresh instance from each call, which hasn't started selecting", () => {
            const other = MultiSelect.create();

            expect(other).not.toBe(multiSelect);
            expect(multiSelect.isActive).toBe(false);
            expect(other.isActive).toBe(false);
        });

        it("stops the current selection when it creates another instance", () => {
            const main = start(events[0]);
            const onMainStopped = vi.fn();
            main.on(MultiSelectEvent.Stopped, onMainStopped);

            const thread = start(events[1]);

            expect(main.isActive).toBe(false);
            expect(onMainStopped).toHaveBeenCalledTimes(1);
            expect(thread.isActive).toBe(true);
        });
    });

    describe("starting and stopping", () => {
        it("starts with the initial event selected", () => {
            multiSelect.start(startOptions());

            expect(multiSelect.isActive).toBe(true);
            expect(multiSelect.currentAction).toBe(MultiSelectAction.Forward);
            expect(multiSelect.count).toBe(1);
            expect(multiSelect.isSelected(events[0].getId()!)).toBe(true);
            expect(multiSelect.initialEventId).toBe(events[0].getId());
        });

        it("emits nothing when started", () => {
            const onUpdate = vi.fn();
            multiSelect.on(MultiSelectEvent.Update, onUpdate);

            multiSelect.start(startOptions());

            expect(onUpdate).not.toHaveBeenCalled();
        });

        it("starts with nothing selected if the initial event is not eligible", () => {
            const sticker = mkEvent({ event: true, type: EventType.Sticker, room: roomId, user, content: {} });
            multiSelect.start(startOptions({ initialEvent: sticker }));

            expect(multiSelect.isActive).toBe(true);
            expect(multiSelect.count).toBe(0);
        });

        it("can't be started again while selecting", () => {
            multiSelect.start(startOptions());

            expect(() => multiSelect.start(startOptions({ initialEvent: events[1] }))).toThrow();
            expect(multiSelect.isSelected(events[0].getId()!)).toBe(true);
        });

        it("can't be started again once stopped", () => {
            multiSelect.start(startOptions());
            multiSelect.stop();

            expect(() => multiSelect.start(startOptions())).toThrow();
            expect(multiSelect.isActive).toBe(false);
        });

        it("emits stopped, not an update, and tells watchers when stopped", () => {
            multiSelect.start(startOptions());
            const onStopped = vi.fn();
            const onUpdate = vi.fn();
            const onWatcher = vi.fn();
            multiSelect.on(MultiSelectEvent.Stopped, onStopped);
            multiSelect.on(MultiSelectEvent.Update, onUpdate);
            multiSelect.watchEvent(events[0].getId()!, onWatcher);

            multiSelect.stop();
            multiSelect.stop();

            expect(multiSelect.isActive).toBe(false);
            expect(multiSelect.count).toBe(0);
            expect(multiSelect.initialEventId).toBeUndefined();
            expect(onStopped).toHaveBeenCalledTimes(1);
            expect(onUpdate).not.toHaveBeenCalled();
            expect(onWatcher).toHaveBeenCalledWith(false);
        });

        it("drops its listeners once stopped, and still lets watchers unwatch", () => {
            multiSelect.start(startOptions());
            multiSelect.on(MultiSelectEvent.Update, vi.fn());
            multiSelect.on(MultiSelectEvent.Stopped, vi.fn());
            multiSelect.on(MultiSelectEvent.LimitReached, vi.fn());
            const unwatch = multiSelect.watchEvent(events[0].getId()!, vi.fn());

            multiSelect.stop();

            expect(multiSelect.listenerCount(MultiSelectEvent.Update)).toBe(0);
            expect(multiSelect.listenerCount(MultiSelectEvent.Stopped)).toBe(0);
            expect(multiSelect.listenerCount(MultiSelectEvent.LimitReached)).toBe(0);
            expect(() => unwatch()).not.toThrow();
        });

        it("does nothing when stopped while not selecting", () => {
            const onStopped = vi.fn();
            multiSelect.on(MultiSelectEvent.Stopped, onStopped);

            multiSelect.stop();

            expect(onStopped).not.toHaveBeenCalled();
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

    describe("deleted events", () => {
        const deletionOf = (event: MatrixEvent): MatrixEvent =>
            mkEvent({
                event: true,
                type: EventType.RoomRedaction,
                room: roomId,
                user,
                content: {},
                redacts: event.getId(),
            });

        beforeEach(() => {
            multiSelect.start(startOptions());
            multiSelect.select(events[1]);
        });

        it("deselects a selected event deleted from this device", () => {
            const onWatcher = vi.fn();
            multiSelect.watchEvent(events[1].getId()!, onWatcher);

            events[1].markLocallyRedacted(deletionOf(events[1]));

            expect(multiSelect.isSelected(events[1].getId()!)).toBe(false);
            expect(multiSelect.count).toBe(1);
            expect(onWatcher).toHaveBeenCalledWith(false);
        });

        it("deselects a selected event when the server's deletion arrives", () => {
            // The room is only used for events in threads, which this isn't.
            events[1].makeRedacted(deletionOf(events[1]), {} as Room);

            expect(multiSelect.isSelected(events[1].getId()!)).toBe(false);
            expect(multiSelect.count).toBe(1);
        });

        it("ignores deletions of events that were deselected", () => {
            multiSelect.unselect(events[1].getId()!);
            const onUpdate = vi.fn();
            multiSelect.on(MultiSelectEvent.Update, onUpdate);

            events[1].markLocallyRedacted(deletionOf(events[1]));

            expect(onUpdate).not.toHaveBeenCalled();
            expect(events[1].listenerCount(MatrixEventEvent.BeforeRedaction)).toBe(0);
        });

        it("stops listening for deletions once stopped", () => {
            multiSelect.stop();

            expect(events[0].listenerCount(MatrixEventEvent.BeforeRedaction)).toBe(0);
            expect(events[1].listenerCount(MatrixEventEvent.BeforeRedaction)).toBe(0);
        });
    });
});
