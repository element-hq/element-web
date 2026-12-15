/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type EventTimelineSet, type MatrixEvent } from "matrix-js-sdk/src/matrix";

/**
 * Build a comparator that orders events the way a timeline set shows them, oldest first, using
 * {@link EventTimelineSet.compareEventOrdering}. That's the order the homeserver gave the events in, which isn't always
 * timestamp order: events do not always arrive in sequence, and remote senders may choose to use a non-current timestamp.
 *
 * Events the set can't place (not loaded in it, or in timeline chunks that aren't linked) fall back to their timestamp,
 * then their event ID.
 *
 * @param timelineSet - The timeline set the events are shown from.
 */
export function compareByTimelineOrder(timelineSet: EventTimelineSet): (a: MatrixEvent, b: MatrixEvent) => number {
    return (a, b) => {
        const order = timelineSet.compareEventOrdering(a.getId() ?? "", b.getId() ?? "");
        if (order !== null) return order;
        return a.getTs() - b.getTs() || (a.getId() ?? "").localeCompare(b.getId() ?? "");
    };
}
