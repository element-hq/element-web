/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EventType, type MatrixClient, type MatrixEvent, type Room, RoomEvent } from "matrix-js-sdk/src/matrix";
import { createTestClient, mkEvent, mkMessage, resetAsyncStoreWithClient, setupAsyncStoreWithClient } from "test-utils";

import { MultiSelectInstanceStore } from "./MultiSelectInstanceStore";
import { type MultiSelect, MultiSelectAction, MultiSelectEvent } from "./MultiSelect";

const roomId = "!room:example.org";
const user = "@alice:example.org";

describe("MultiSelectInstanceStore", () => {
    let client: MatrixClient;
    let store: MultiSelectInstanceStore;
    let events: MatrixEvent[];

    const start = (instance: MultiSelect, initialEvent: MatrixEvent): void =>
        instance.start({
            action: MultiSelectAction.Forward,
            compareEvents: (a, b) => a.getTs() - b.getTs(),
            initialEvent,
        });

    beforeEach(async () => {
        client = createTestClient();
        store = new MultiSelectInstanceStore();
        await setupAsyncStoreWithClient(store, client);
        events = Array.from({ length: 3 }, (_, i) => mkMessage({ event: true, room: roomId, user, ts: i }));
    });

    afterEach(async () => {
        await resetAsyncStoreWithClient(store);
        store.destroy();
    });

    it("lets only one instance select at a time", () => {
        const main = store.create();
        const thread = store.create();
        const onMainUpdate = vi.fn();
        main.on(MultiSelectEvent.Update, onMainUpdate);
        start(main, events[0]);
        onMainUpdate.mockClear();

        start(thread, events[1]);

        expect(main.isActive).toBe(false);
        expect(thread.isActive).toBe(true);
        expect(onMainUpdate).toHaveBeenCalledTimes(1);
        expect(store.activeInstance).toBe(thread);
    });

    it("has no active instance when nothing is selecting", () => {
        store.create();

        expect(store.activeInstance).toBeNull();
    });

    it("forgets an instance once it is disposed", () => {
        const main = store.create();
        const thread = store.create();
        main.dispose();

        // Starting the other instance must not touch the disposed one.
        expect(() => start(thread, events[0])).not.toThrow();
        expect(store.activeInstance).toBe(thread);
    });

    it("passes deleted events on to the instances", () => {
        const main = store.create();
        start(main, events[0]);
        main.select(events[1]);
        const redaction = mkEvent({
            event: true,
            type: EventType.RoomRedaction,
            room: roomId,
            user,
            content: {},
            redacts: events[1].getId(),
        });

        client.emit(RoomEvent.Redaction, redaction, { roomId } as Room);

        expect(main.isSelected(events[1].getId()!)).toBe(false);
        expect(main.count).toBe(1);
    });

    it("stops every instance when the client goes away", async () => {
        const main = store.create();
        start(main, events[0]);

        await resetAsyncStoreWithClient(store);

        expect(main.isActive).toBe(false);
    });
});
