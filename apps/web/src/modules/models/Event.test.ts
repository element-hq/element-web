/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect } from "vitest";
import { EventStatus, MatrixEvent, type IEvent, type RoomMember } from "matrix-js-sdk/src/matrix";

import { getModuleMatrixEvent } from "./Event";

/**
 * Create a MatrixEvent, optionally with a sender resolved on it.
 * @param event Partial event JSON.
 * @param senderId The user ID to use for the resolved sender, or undefined for an unresolved sender.
 */
function mkEvent(event: Partial<IEvent>, senderId?: string): MatrixEvent {
    const mxEvent = new MatrixEvent(event);
    if (senderId) {
        mxEvent.sender = { userId: senderId } as RoomMember;
    }
    return mxEvent;
}

describe("getModuleMatrixEvent", () => {
    it("should convert a message event", () => {
        const mxEvent = mkEvent(
            {
                event_id: "$event:example.org",
                type: "m.room.message",
                room_id: "!room:example.org",
                sender: "@alice:example.org",
                origin_server_ts: 1234,
                content: { msgtype: "m.text", body: "hello" },
                unsigned: { age: 5 },
            },
            "@alice:example.org",
        );

        expect(getModuleMatrixEvent(mxEvent)).toEqual({
            content: { msgtype: "m.text", body: "hello" },
            eventId: "$event:example.org",
            originServerTs: 1234,
            roomId: "!room:example.org",
            sender: "@alice:example.org",
            stateKey: undefined,
            type: "m.room.message",
            unsigned: { age: 5 },
            wireContent: { msgtype: "m.text", body: "hello" },
            isEncrypted: false,
            isLocalEcho: false,
        });
    });

    it("should include both the decrypted and the wire content of an encrypted event", () => {
        const mxEvent = mkEvent(
            {
                event_id: "$event:example.org",
                type: "m.room.message",
                room_id: "!room:example.org",
                sender: "@alice:example.org",
                content: { msgtype: "m.text", body: "hello" },
            },
            "@alice:example.org",
        );
        const wireContent = {
            "algorithm": "m.megolm.v1.aes-sha2",
            "ciphertext": "secret",
            "org.example.outer": "outer",
        };
        mxEvent.makeEncrypted("m.room.encrypted", wireContent, "curve25519", "ed25519");

        expect(getModuleMatrixEvent(mxEvent)).toEqual(
            expect.objectContaining({
                type: "m.room.message",
                content: { msgtype: "m.text", body: "hello" },
                wireContent,
                isEncrypted: true,
            }),
        );
    });

    it("should use the wire content and encryption of the latest edit", () => {
        const original = mkEvent(
            {
                event_id: "$event:example.org",
                type: "m.room.message",
                room_id: "!room:example.org",
                sender: "@alice:example.org",
                content: { msgtype: "m.text", body: "hello" },
            },
            "@alice:example.org",
        );
        const edit = mkEvent(
            {
                event_id: "$edit:example.org",
                type: "m.room.message",
                room_id: "!room:example.org",
                sender: "@alice:example.org",
                content: {
                    "msgtype": "m.text",
                    "body": "* edited",
                    "m.new_content": { msgtype: "m.text", body: "edited" },
                    "m.relates_to": { rel_type: "m.replace", event_id: "$event:example.org" },
                },
            },
            "@alice:example.org",
        );
        const wireContent = {
            "algorithm": "m.megolm.v1.aes-sha2",
            "ciphertext": "secret",
            "org.example.outer": "edit",
        };
        edit.makeEncrypted("m.room.encrypted", wireContent, "curve25519", "ed25519");
        original.makeReplaced(edit);

        expect(getModuleMatrixEvent(original)).toEqual(
            expect.objectContaining({
                eventId: "$event:example.org",
                content: { msgtype: "m.text", body: "edited" },
                wireContent,
                isEncrypted: true,
            }),
        );
    });

    it("should be a local echo until the server sends the event back", () => {
        const event = {
            event_id: "~local",
            type: "m.room.message",
            room_id: "!room:example.org",
            sender: "@alice:example.org",
            content: { msgtype: "m.text", body: "hello" },
        };
        const mxEvent = mkEvent(event, "@alice:example.org");
        mxEvent.setStatus(EventStatus.SENDING);
        expect(getModuleMatrixEvent(mxEvent)?.isLocalEcho).toBe(true);

        mxEvent.handleRemoteEcho({ ...event, event_id: "$event:example.org" });
        expect(getModuleMatrixEvent(mxEvent)?.isLocalEcho).toBe(false);
    });

    it("should be a local echo while an edit is being sent", () => {
        const base = { type: "m.room.message", room_id: "!room:example.org", sender: "@alice:example.org" };
        const original = mkEvent(
            { ...base, event_id: "$event:example.org", content: { msgtype: "m.text", body: "hello" } },
            "@alice:example.org",
        );
        const edit = mkEvent(
            { ...base, event_id: "~edit", content: { "m.new_content": { msgtype: "m.text", body: "edited" } } },
            "@alice:example.org",
        );
        edit.setStatus(EventStatus.ENCRYPTING);
        original.makeReplaced(edit);

        // The ID is still that of the original event, so it can't be used to detect the local echo.
        expect(getModuleMatrixEvent(original)).toEqual(
            expect.objectContaining({ eventId: "$event:example.org", isLocalEcho: true }),
        );

        edit.setStatus(null);
        expect(getModuleMatrixEvent(original)?.isLocalEcho).toBe(false);
    });

    it("should include the state key of a state event", () => {
        const mxEvent = mkEvent(
            {
                event_id: "$event:example.org",
                type: "m.room.member",
                room_id: "!room:example.org",
                sender: "@alice:example.org",
                state_key: "@bob:example.org",
                content: { membership: "join" },
            },
            "@alice:example.org",
        );

        expect(getModuleMatrixEvent(mxEvent)).toEqual(
            expect.objectContaining({
                stateKey: "@bob:example.org",
                type: "m.room.member",
            }),
        );
    });

    it("should return null if the event has no event ID", () => {
        const mxEvent = mkEvent(
            {
                type: "m.room.message",
                room_id: "!room:example.org",
                sender: "@alice:example.org",
                content: { msgtype: "m.text", body: "hello" },
            },
            "@alice:example.org",
        );

        expect(getModuleMatrixEvent(mxEvent)).toBeNull();
    });

    it("should return null if the event has no room ID", () => {
        const mxEvent = mkEvent(
            {
                event_id: "$event:example.org",
                type: "m.room.message",
                sender: "@alice:example.org",
                content: { msgtype: "m.text", body: "hello" },
            },
            "@alice:example.org",
        );

        expect(getModuleMatrixEvent(mxEvent)).toBeNull();
    });

    it("should return null if the event has no resolved sender", () => {
        const mxEvent = mkEvent({
            event_id: "$event:example.org",
            type: "m.room.message",
            room_id: "!room:example.org",
            sender: "@alice:example.org",
            content: { msgtype: "m.text", body: "hello" },
        });

        expect(getModuleMatrixEvent(mxEvent)).toBeNull();
    });
});
