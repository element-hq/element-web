/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { EventType, M_BEACON_INFO, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

/**
 * Whether an event is part of setting a room up, going by the event alone: a state event sent by
 * the room's creator, other than a beacon or a membership event that is not the creator joining.
 *
 * The timelines treat the run of these events straight after the create event as the room's
 * setup. Where that run ends for other reasons, such as a change of day, is up to the caller.
 *
 * @param createEvent - The room's `m.room.create` event.
 * @param event - The event to check.
 */
export function isRoomSetupEvent(createEvent: MatrixEvent, event: MatrixEvent): boolean {
    const creator = createEvent.getSender();
    const eventType = event.getType();

    if (
        eventType === EventType.RoomMember &&
        (event.getStateKey() !== creator || event.getContent()["membership"] !== KnownMembership.Join)
    ) {
        return false;
    }

    // Beacons are not part of setting the room up, and should be shown in the timeline.
    if (M_BEACON_INFO.matches(eventType)) return false;

    return event.isState() && event.getSender() === creator;
}
