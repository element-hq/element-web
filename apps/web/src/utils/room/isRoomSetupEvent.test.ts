/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { EventType, M_BEACON_INFO, MatrixEvent } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { isRoomSetupEvent } from "./isRoomSetupEvent";

const CREATOR = "@alice:example.org";
const OTHER_USER = "@bob:example.org";

/** An event in the room. Leave `stateKey` out for an event that is not a state event. */
const makeEvent = (type: string, sender: string, content: object, stateKey?: string): MatrixEvent =>
    new MatrixEvent({ type, sender, content, state_key: stateKey, room_id: "!room:example.org" });

describe("isRoomSetupEvent", () => {
    const createEvent = makeEvent(EventType.RoomCreate, CREATOR, {}, "");
    const join = { membership: KnownMembership.Join };

    it.each([
        ["a state event from the creator", makeEvent(EventType.RoomName, CREATOR, { name: "Room" }, ""), true],
        ["the creator joining", makeEvent(EventType.RoomMember, CREATOR, join, CREATOR), true],
        [
            "the creator inviting someone",
            makeEvent(EventType.RoomMember, CREATOR, { membership: KnownMembership.Invite }, OTHER_USER),
            false,
        ],
        ["someone else joining", makeEvent(EventType.RoomMember, OTHER_USER, join, OTHER_USER), false],
        ["a state event from someone else", makeEvent(EventType.RoomName, OTHER_USER, { name: "Room" }, ""), false],
        ["a beacon from the creator", makeEvent(M_BEACON_INFO.name, CREATOR, {}, CREATOR), false],
        ["a message from the creator", makeEvent(EventType.RoomMessage, CREATOR, { body: "hi" }), false],
    ])("for %s", (_name, event, expected) => {
        expect(isRoomSetupEvent(createEvent, event)).toBe(expected);
    });
});
