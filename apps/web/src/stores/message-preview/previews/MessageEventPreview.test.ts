/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeAll } from "vitest";
import { RelationType } from "matrix-js-sdk/src/matrix";
import { DecryptionFailureCode } from "matrix-js-sdk/src/crypto-api";
import { mkDecryptionFailureMatrixEvent } from "matrix-js-sdk/src/testing";
import { mkEvent, stubClient } from "test-utils";

// Import directly from the file to avoid circular dependencies with MessagePreviewStore
import { MessageEventPreview } from "./MessageEventPreview";

describe("MessageEventPreview", () => {
    const preview = new MessageEventPreview();
    const userId = "@user:example.com";

    beforeAll(() => {
        stubClient();
    });

    describe("getTextFor", () => {
        it("when called with an event with empty content should return null", () => {
            const event = mkEvent({
                event: true,
                content: {},
                user: userId,
                type: "m.room.message",
            });
            expect(preview.getTextFor(event)).toBeNull();
        });

        it("when called with an event with empty body should return null", () => {
            const event = mkEvent({
                event: true,
                content: {
                    body: "",
                },
                user: userId,
                type: "m.room.message",
            });
            expect(preview.getTextFor(event)).toBeNull();
        });

        it("when called with an event with body should return »user: body«", () => {
            const event = mkEvent({
                event: true,
                content: {
                    body: "test body",
                },
                user: userId,
                type: "m.room.message",
            });
            expect(preview.getTextFor(event)).toBe(`${userId}: test body`);
        });

        it("when called for a replaced event with new content should return the new content body", () => {
            const event = mkEvent({
                event: true,
                content: {
                    ["m.new_content"]: {
                        body: "test new content body",
                    },
                    ["m.relates_to"]: {
                        rel_type: RelationType.Replace,
                        event_id: "$asd123",
                    },
                },
                user: userId,
                type: "m.room.message",
            });
            expect(preview.getTextFor(event)).toBe(`${userId}: test new content body`);
        });

        it("should return »user: Unable to decrypt message« for a decryption failure", async () => {
            const event = await mkDecryptionFailureMatrixEvent({
                code: DecryptionFailureCode.MEGOLM_UNKNOWN_INBOUND_SESSION_ID,
                msg: "The sender's device has not sent us the keys for this message.",
                roomId: "!room:example.com",
                sender: userId,
            });
            expect(preview.getTextFor(event)).toBe(`${userId}: Unable to decrypt message`);
        });

        describe.each(["m.gallery", "dm.filament.gallery"])("for a %s message", (msgtype) => {
            const item = { itemtype: "m.image", body: "a.png", url: "mxc://server/a" };

            it("should return the caption", () => {
                const event = mkEvent({
                    event: true,
                    content: { msgtype, body: "Holiday", itemtypes: [item, item] },
                    user: userId,
                    type: "m.room.message",
                });
                expect(preview.getTextFor(event)).toBe(`${userId}: Holiday`);
            });

            it("should return the number of items when there is no caption", () => {
                const event = mkEvent({
                    event: true,
                    content: { msgtype, body: "", itemtypes: [item, item] },
                    user: userId,
                    type: "m.room.message",
                });
                expect(preview.getTextFor(event)).toBe(`${userId}: 2 items`);
            });

            it("should return the number of items when the caption is missing", () => {
                const event = mkEvent({
                    event: true,
                    content: { msgtype, itemtypes: [item] },
                    user: userId,
                    type: "m.room.message",
                });
                expect(preview.getTextFor(event)).toBe(`${userId}: 1 item`);
            });
        });
    });
});
