/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect } from "vitest";
import { EventStatus, EventType, type IEvent, M_POLL_START, MsgType, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { mkEvent } from "test-utils";

import { isSelectableForMultiForward } from "./isSelectableForMultiForward";

const roomId = "!room:example.org";
const user = "@alice:example.org";

function mkMessageOfType(msgtype: string, extra: Partial<Parameters<typeof mkEvent>[0]> = {}): MatrixEvent {
    return mkEvent({
        event: true,
        type: EventType.RoomMessage,
        room: roomId,
        user,
        content: { msgtype, body: "hello" },
        ...extra,
    });
}

describe("isSelectableForMultiForward", () => {
    it.each([
        MsgType.Text,
        MsgType.Emote,
        MsgType.Notice,
        MsgType.Image,
        MsgType.Video,
        MsgType.Audio,
        MsgType.File,
        MsgType.Location,
        "m.gallery",
        "dm.filament.gallery",
    ])("allows %s messages", (msgtype) => {
        expect(isSelectableForMultiForward(mkMessageOfType(msgtype))).toBe(true);
    });

    it("excludes other message types", () => {
        expect(isSelectableForMultiForward(mkMessageOfType(MsgType.KeyVerificationRequest))).toBe(false);
        expect(isSelectableForMultiForward(mkMessageOfType("m.bad.encrypted"))).toBe(false);
    });

    it.each([EventStatus.SENDING, EventStatus.QUEUED, EventStatus.NOT_SENT, EventStatus.SENT])(
        "excludes messages with status %s",
        (status) => {
            expect(isSelectableForMultiForward(mkMessageOfType(MsgType.Text, { status }))).toBe(false);
        },
    );

    it("excludes deleted messages", () => {
        // isRedacted() only checks that redacted_because is present, so a partial redaction event is enough.
        const redactedBecause = { type: EventType.RoomRedaction } as IEvent;
        const event = mkMessageOfType(MsgType.Text, { unsigned: { redacted_because: redactedBecause } });
        expect(isSelectableForMultiForward(event)).toBe(false);
    });

    it("excludes stickers, polls, encrypted messages and room events", () => {
        const make = (type: string, skey?: string): MatrixEvent =>
            mkEvent({ event: true, type, room: roomId, user, content: {}, skey });

        expect(isSelectableForMultiForward(make(EventType.Sticker))).toBe(false);
        expect(isSelectableForMultiForward(make(M_POLL_START.name))).toBe(false);
        expect(isSelectableForMultiForward(make(EventType.RoomMessageEncrypted))).toBe(false);
        expect(isSelectableForMultiForward(make(EventType.RoomName, ""))).toBe(false);
    });
});
