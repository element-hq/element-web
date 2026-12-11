/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach } from "vitest";
import { EventTimeline, EventTimelineSet, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { mkMessage } from "test-utils";

import { compareByTimelineOrder } from "./compareByTimelineOrder";

const roomId = "!room:example.org";
const user = "@alice:example.org";

describe("compareByTimelineOrder", () => {
    let timelineSet: EventTimelineSet;
    let timelineEvents: MatrixEvent[];

    const makeEvent = (ts: number): MatrixEvent => mkMessage({ event: true, room: roomId, user, ts });

    /** Add events to the end of a timeline chunk, oldest first. */
    const append = (events: MatrixEvent[], timeline = timelineSet.getLiveTimeline()): void => {
        for (const event of events) {
            timelineSet.addEventToTimeline(event, timeline, { toStartOfTimeline: false, addToState: false });
        }
    };

    const sorted = (events: MatrixEvent[]): MatrixEvent[] => [...events].sort(compareByTimelineOrder(timelineSet));

    beforeEach(() => {
        // No room, so the timeline set accepts any event without checking it belongs. Timeline support allows
        // adding more than one timeline chunk.
        timelineSet = new EventTimelineSet(undefined, { timelineSupport: true });
        timelineEvents = Array.from({ length: 10 }, (_, i) => makeEvent(i));
        append(timelineEvents);
    });

    it("orders events the way the timeline shows them", () => {
        expect(sorted([timelineEvents[7], timelineEvents[2], timelineEvents[9], timelineEvents[4]])).toEqual([
            timelineEvents[2],
            timelineEvents[4],
            timelineEvents[7],
            timelineEvents[9],
        ]);
    });

    it("uses the timeline order even when timestamps disagree", () => {
        // A remote server with a slow clock: shown later, but with an earlier timestamp.
        const skewed = makeEvent(-1000);
        append([skewed]);

        expect(sorted([skewed, timelineEvents[3]])).toEqual([timelineEvents[3], skewed]);
    });

    it("stays correct after older events are loaded", () => {
        const compare = compareByTimelineOrder(timelineSet);
        const older = makeEvent(-1);
        timelineSet.addEventToTimeline(older, timelineSet.getLiveTimeline(), {
            toStartOfTimeline: true,
            addToState: false,
        });

        expect([timelineEvents[6], older, timelineEvents[1]].sort(compare)).toEqual([
            older,
            timelineEvents[1],
            timelineEvents[6],
        ]);
    });

    it("orders events in linked timeline chunks", () => {
        // An older chunk, linked in front of the live timeline, whose timestamps are later than the live ones.
        const olderChunk = timelineSet.addTimeline();
        olderChunk.setNeighbouringTimeline(timelineSet.getLiveTimeline(), EventTimeline.FORWARDS);
        timelineSet.getLiveTimeline().setNeighbouringTimeline(olderChunk, EventTimeline.BACKWARDS);
        const older = makeEvent(5000);
        append([older], olderChunk);

        expect(sorted([timelineEvents[0], older])).toEqual([older, timelineEvents[0]]);
    });

    it("falls back to timestamps for chunks that aren't linked", () => {
        const unlinkedChunk = timelineSet.addTimeline();
        const unlinked = makeEvent(-5);
        append([unlinked], unlinkedChunk);

        expect(sorted([timelineEvents[0], unlinked])).toEqual([unlinked, timelineEvents[0]]);
    });

    it("falls back to timestamps, then event ID, for events that aren't loaded", () => {
        const notLoadedLater = makeEvent(50);
        const notLoadedEarlier = makeEvent(-50);
        const sameTsA = mkMessage({ event: true, room: roomId, user, ts: 100, id: "$a" });
        const sameTsB = mkMessage({ event: true, room: roomId, user, ts: 100, id: "$b" });

        expect(sorted([sameTsB, notLoadedLater, sameTsA, notLoadedEarlier])).toEqual([
            notLoadedEarlier,
            notLoadedLater,
            sameTsA,
            sameTsB,
        ]);
    });
});
