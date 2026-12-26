/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach } from "vitest";
import { render } from "test-utils-rtl";
import { EventType, MatrixEvent, Room } from "matrix-js-sdk/src/matrix";
import { mkDecryptionFailureMatrixEvent } from "matrix-js-sdk/src/testing";
import { DecryptionFailureCode } from "matrix-js-sdk/src/crypto-api";
import React from "react";

import { mkEvent, stubClient, mkMessage } from "test-utils";
import ViewSource from "./ViewSource";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import userEvent from "@testing-library/user-event";

describe("ViewSource", () => {
    const ROOM_ID = "!roomId:example.org";
    const SENDER = "@alice:example.org";

    let redactedMessageEvent: MatrixEvent;

    const redactionEvent = mkEvent({
        user: SENDER,
        event: true,
        type: EventType.RoomRedaction,
        content: {},
    });

    beforeEach(() => {
        redactedMessageEvent = new MatrixEvent({
            type: EventType.RoomMessageEncrypted,
            room_id: ROOM_ID,
            sender: SENDER,
            content: {},
            state_key: undefined,
        });
        redactedMessageEvent.makeRedacted(redactionEvent, new Room(ROOM_ID, stubClient(), SENDER));
    });

    beforeEach(stubClient);

    it("should render", () => {
        const event = mkMessage({
            msg: "hello",
            user: SENDER,
            room: ROOM_ID,
            event: true,
            id: "$event1:example.org",
        });
        const { asFragment } = render(<ViewSource mxEvent={event} onFinished={() => {}} />);
        expect(asFragment()).toMatchSnapshot();
    });

    // See https://github.com/vector-im/element-web/issues/24165
    it("doesn't error when viewing redacted encrypted messages", () => {
        // Sanity checks
        expect(redactedMessageEvent.isEncrypted()).toBeTruthy();
        expect(redactedMessageEvent.getClearContent()).toBe(null);

        expect(() => render(<ViewSource mxEvent={redactedMessageEvent} onFinished={() => {}} />)).not.toThrow();
    });

    describe("decrypted event source", () => {
        const EVENT_ID = "$encrypted:example.org";
        const plainContent = { msgtype: "m.text", body: "hello" };
        const encryptedContent = {
            algorithm: "m.megolm.v1.aes-sha2",
            ciphertext: "ciphertext",
            device_id: "DEVICE",
            sender_key: "sender_key",
            session_id: "session_id",
        };
        // The encrypted event as it comes down sync
        const wireEvent = {
            type: EventType.RoomMessageEncrypted,
            event_id: EVENT_ID,
            room_id: ROOM_ID,
            sender: SENDER,
            origin_server_ts: 1234,
            content: encryptedContent,
            unsigned: { age: 5 },
        };

        /** Parses the JSON shown in the "Decrypted event source" section. */
        const getDecryptedSource = (container: HTMLElement): unknown =>
            JSON.parse(container.querySelector("details pre")!.textContent!);

        it("shows the same fields for events sent from this device and events received from sync", async () => {
            // Sent from this device: encrypted locally, then updated by the remote echo
            const sentEvent = new MatrixEvent({
                type: EventType.RoomMessage,
                room_id: ROOM_ID,
                sender: SENDER,
                content: plainContent,
            });
            sentEvent.makeEncrypted(EventType.RoomMessageEncrypted, encryptedContent, "curve25519", "ed25519");
            sentEvent.handleRemoteEcho(wireEvent);

            // Received from sync: the crypto library returns the decrypted payload merged with the outer metadata
            const receivedEvent = new MatrixEvent(wireEvent);
            await receivedEvent.attemptDecryption({
                decryptEvent: async () => ({
                    clearEvent: { ...wireEvent, type: EventType.RoomMessage, content: plainContent },
                    senderCurve25519Key: "curve25519",
                    claimedEd25519Key: "ed25519",
                }),
            } as unknown as Parameters<MatrixEvent["attemptDecryption"]>[0]);

            const expected = { ...wireEvent, type: EventType.RoomMessage, content: plainContent };
            const { container: sentContainer } = render(<ViewSource mxEvent={sentEvent} onFinished={() => {}} />);
            expect(getDecryptedSource(sentContainer)).toEqual(expected);
            const { container: receivedContainer } = render(
                <ViewSource mxEvent={receivedEvent} onFinished={() => {}} />,
            );
            expect(getDecryptedSource(receivedContainer)).toEqual(expected);
        });

        it("shows that the decrypted source is unavailable for an event that failed to decrypt", async () => {
            const event = await mkDecryptionFailureMatrixEvent({
                roomId: ROOM_ID,
                sender: SENDER,
                code: DecryptionFailureCode.MEGOLM_UNKNOWN_INBOUND_SESSION_ID,
                msg: "no session",
            });

            const { getByText, queryByText } = render(<ViewSource mxEvent={event} onFinished={() => {}} />);

            expect(getByText("Decrypted source unavailable")).toBeInTheDocument();
            expect(queryByText(/m\.bad\.encrypted/)).not.toBeInTheDocument();
        });
    });

    it("should be able to edit a message", async () => {
        const event = mkMessage({
            msg: "Test",
            user: MatrixClientPeg.get()!.getSafeUserId(),
            room: ROOM_ID,
            event: true,
            id: "$event2:example.org",
        });
        const { getByRole, asFragment } = render(<ViewSource mxEvent={event} onFinished={() => {}} />);
        const editButton = getByRole("button", { name: "Edit" });
        expect(editButton).toBeInTheDocument();
        await userEvent.click(editButton);
        expect(asFragment()).toMatchSnapshot();
    });
});
