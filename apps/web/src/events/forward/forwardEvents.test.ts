/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { type IContent, type MatrixClient, type MatrixEvent, RelationType } from "matrix-js-sdk/src/matrix";
import { mkEvent, mkMessage, mkStubRoom, stubClient } from "test-utils";

import { forwardEvents } from "./forwardEvents";

const roomId = "!source:example.org";
const user = "@alice:example.org";

describe("forwardEvents", () => {
    let cli: MatrixClient;
    let events: MatrixEvent[];

    beforeEach(() => {
        cli = stubClient();
        vi.mocked(cli.getRoom).mockReturnValue(mkStubRoom(roomId, "Source", cli));
        vi.mocked(cli.sendEvent).mockResolvedValue({ event_id: "$sent" });
        events = ["one", "two", "three"].map((msg) => mkMessage({ event: true, room: roomId, user, msg }));
    });

    /** The bodies sent to `targetRoomId`, in the order they were sent. */
    const bodiesSentTo = (targetRoomId: string): string[] =>
        vi
            .mocked(cli.sendEvent)
            .mock.calls.filter(([id]) => id === targetRoomId)
            // The mock's types follow the overload where the third argument is the event type, not the one used here.
            .map(([, , content]) => (content as unknown as IContent).body);

    it("sends every event to every room, in order", async () => {
        await forwardEvents(cli, events, ["!a:example.org", "!b:example.org"]);

        expect(bodiesSentTo("!a:example.org")).toEqual(["one", "two", "three"]);
        expect(bodiesSentTo("!b:example.org")).toEqual(["one", "two", "three"]);
    });

    it("starts every send without waiting for the earlier ones to finish", () => {
        // Sends that never finish: every event must still have been handed to the client.
        vi.mocked(cli.sendEvent).mockReturnValue(new Promise(() => {}));

        void forwardEvents(cli, events, ["!a:example.org", "!b:example.org"]);

        expect(bodiesSentTo("!a:example.org")).toEqual(["one", "two", "three"]);
        expect(bodiesSentTo("!b:example.org")).toEqual(["one", "two", "three"]);
    });

    it("resolves once every send has finished, even when one fails", async () => {
        vi.mocked(cli.sendEvent).mockRejectedValueOnce(new Error("Failed"));

        await expect(forwardEvents(cli, events, ["!a:example.org"])).resolves.toBeUndefined();

        expect(bodiesSentTo("!a:example.org")).toEqual(["one", "two", "three"]);
    });

    it("sends each room its own copy of the content", async () => {
        await forwardEvents(cli, events.slice(0, 1), ["!a:example.org", "!b:example.org"]);

        const [[, , first], [, , second]] = vi.mocked(cli.sendEvent).mock.calls;
        expect(first).toEqual(second);
        expect(first).not.toBe(second);
    });

    it("drops the relations of the original event", async () => {
        const reply = mkEvent({
            event: true,
            type: "m.room.message",
            room: roomId,
            user,
            content: {
                "msgtype": "m.text",
                "body": "A reply",
                "m.relates_to": { rel_type: RelationType.Thread, event_id: "$root" },
            },
        });

        await forwardEvents(cli, [reply], ["!a:example.org"]);

        expect(cli.sendEvent).toHaveBeenCalledWith(
            "!a:example.org",
            "m.room.message",
            expect.not.objectContaining({ "m.relates_to": expect.anything() }),
        );
    });
});
