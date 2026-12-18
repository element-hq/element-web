/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
    ContentHelpers,
    type MatrixClient,
    type LegacyLocationEventContent,
    type MLocationEventContent,
    MatrixEvent,
    RoomMember,
    THREAD_RELATION_TYPE,
} from "matrix-js-sdk/src/matrix";

import { doMaybeLocalRoomAction } from "../../../utils/local-room";
import { LocationShareType, shareLocation, type ShareLocationFn } from "./shareLocation";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { TimelineRenderingType } from "../../../contexts/RoomContext";
import Modal from "../../../Modal";

vi.mock("../../../utils/local-room", () => ({
    doMaybeLocalRoomAction: vi.fn(),
}));

describe("shareLocation", () => {
    const roomId = "!room:example.com";
    const userId = "@me:example.com";
    const shareType = LocationShareType.Pin;
    const content = { test: "location content" } as unknown as LegacyLocationEventContent & MLocationEventContent;
    const replyToEvent = new MatrixEvent({
        type: "m.room.message",
        room_id: roomId,
        event_id: "$reply-to",
        sender: "@bert:example.com",
        content: { msgtype: "m.text", body: "Where are you?" },
    });
    replyToEvent.sender = new RoomMember(roomId, "@bert:example.com");
    let client: MatrixClient;
    let shareLocationFn: ShareLocationFn;

    beforeEach(() => {
        client = {
            getSafeUserId: vi.fn().mockReturnValue(userId),
            sendMessage: vi.fn(),
        } as unknown as MatrixClient;

        // shareLocation adds fields to the content, so give each call its own copy
        vi.spyOn(ContentHelpers, "makeLocationContent").mockImplementation(() => ({ ...content }));
        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>, client?: MatrixClient) => {
                return fn(roomId);
            },
        );
        vi.spyOn(defaultDispatcher, "dispatch");

        shareLocationFn = shareLocation(client, roomId, shareType, undefined, () => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("should forward the call to doMaybeLocalRoomAction", async () => {
        await shareLocationFn({ uri: "https://example.com/" });
        expect(client.sendMessage).toHaveBeenCalledWith(roomId, null, { ...content, "m.mentions": {} });
        expect(defaultDispatcher.dispatch).not.toHaveBeenCalled();
    });

    it("should send the location as a reply and clear the reply", async () => {
        shareLocationFn = shareLocation(client, roomId, shareType, undefined, () => {}, {
            event: replyToEvent,
            timelineRenderingType: TimelineRenderingType.Room,
        });

        await shareLocationFn({ uri: "https://example.com/" });

        expect(client.sendMessage).toHaveBeenCalledWith(roomId, null, {
            ...content,
            "m.mentions": { user_ids: ["@bert:example.com"] },
            "m.relates_to": { "m.in_reply_to": { event_id: replyToEvent.getId() } },
        });
        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
            action: "reply_to_event",
            event: null,
            context: TimelineRenderingType.Room,
        });
    });

    it("should send the location as a reply within a thread", async () => {
        const threadId = "$thread-root";
        shareLocationFn = shareLocation(
            client,
            roomId,
            shareType,
            { rel_type: THREAD_RELATION_TYPE.name, event_id: threadId },
            () => {},
            { event: replyToEvent, timelineRenderingType: TimelineRenderingType.Thread },
        );

        await shareLocationFn({ uri: "https://example.com/" });

        expect(client.sendMessage).toHaveBeenCalledWith(
            roomId,
            threadId,
            expect.objectContaining({
                "m.relates_to": { "m.in_reply_to": { event_id: replyToEvent.getId() } },
            }),
        );
        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
            action: "reply_to_event",
            event: null,
            context: TimelineRenderingType.Thread,
        });
    });

    it("should keep the reply if the location fails to send", async () => {
        vi.spyOn(Modal, "createDialog").mockReturnValue({} as ReturnType<typeof Modal.createDialog>);
        vi.mocked(client.sendMessage).mockRejectedValue(new Error("Network error"));
        shareLocationFn = shareLocation(client, roomId, shareType, undefined, () => {}, {
            event: replyToEvent,
            timelineRenderingType: TimelineRenderingType.Room,
        });

        await shareLocationFn({ uri: "https://example.com/" });

        expect(Modal.createDialog).toHaveBeenCalled();
        expect(defaultDispatcher.dispatch).not.toHaveBeenCalled();
    });
});
