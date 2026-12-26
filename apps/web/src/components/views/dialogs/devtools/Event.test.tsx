/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render } from "test-utils-rtl";
import {
    Room,
    PendingEventOrdering,
    EventType,
    MsgType,
    type MatrixClient,
    type MatrixEvent,
} from "matrix-js-sdk/src/matrix";
import { describe, it, expect } from "vitest";

import { createTestClient, mkEvent } from "test-utils";
import MatrixClientContext from "../../../../contexts/MatrixClientContext";
import { DevtoolsContext } from "./BaseTool";
import { TimelineEventEditor } from "./Event";

function renderTimelineEventEditor(
    cli: MatrixClient,
    { mxEvent, threadRootId }: { mxEvent?: MatrixEvent; threadRootId?: string } = {},
): ReturnType<typeof render> {
    function Wrapper({ children }: { children: React.ReactNode }): React.ReactNode {
        return (
            <MatrixClientContext.Provider value={cli}>
                <DevtoolsContext.Provider
                    value={{
                        room: new Room("!roomId", cli, "@alice:example.com", {
                            pendingEventOrdering: PendingEventOrdering.Detached,
                        }),
                        threadRootId,
                    }}
                >
                    {children}
                </DevtoolsContext.Provider>
            </MatrixClientContext.Provider>
        );
    }

    return render(<TimelineEventEditor mxEvent={mxEvent} onBack={() => {}} />, { wrapper: Wrapper });
}

describe("<EventEditor />", () => {
    it("should render", () => {
        const cli = createTestClient();
        const { asFragment } = renderTimelineEventEditor(cli);
        expect(asFragment()).toMatchSnapshot();
    });

    it.each(["m.url_previews", "com.beeper.linkpreviews"])(
        "should preserve the %s field when editing an event",
        (field) => {
            const cli = createTestClient();
            const linkPreviews = [
                { "og:title": "Example", "matrix:image:size": 1234, "og:url": "https://example.com" },
            ];
            const mxEvent = mkEvent({
                event: true,
                type: EventType.RoomMessage,
                room: "!roomId",
                user: "@alice:example.com",
                content: {
                    body: "https://example.com",
                    msgtype: MsgType.Text,
                    [field]: linkPreviews,
                },
            });

            const { getByLabelText } = renderTimelineEventEditor(cli, { mxEvent });
            const content = getByLabelText("Event Content") as HTMLTextAreaElement;
            expect(JSON.parse(content.value)[field]).toEqual(linkPreviews);
        },
    );

    it("should omit the bundled URL previews when the edited event has none", () => {
        const cli = createTestClient();
        const mxEvent = mkEvent({
            event: true,
            type: EventType.RoomMessage,
            room: "!roomId",
            user: "@alice:example.com",
            content: {
                body: "hello world",
                msgtype: MsgType.Text,
            },
        });

        const { getByLabelText } = renderTimelineEventEditor(cli, { mxEvent });
        const content = getByLabelText("Event Content") as HTMLTextAreaElement;
        expect(JSON.parse(content.value)).not.toHaveProperty("m.url_previews");
        expect(JSON.parse(content.value)).not.toHaveProperty("com.beeper.linkpreviews");
        expect(JSON.parse(content.value)).not.toHaveProperty("format");
        expect(JSON.parse(content.value)).not.toHaveProperty("formatted_body");
        expect(JSON.parse(content.value)["m.new_content"]).not.toHaveProperty("format");
        expect(JSON.parse(content.value)["m.new_content"]).not.toHaveProperty("formatted_body");
    });

    it("should preserve the HTML formatting when editing an event", () => {
        const cli = createTestClient();
        const formattedBody = "<table><tr><td>cell</td></tr></table>";
        const mxEvent = mkEvent({
            event: true,
            type: EventType.RoomMessage,
            room: "!roomId",
            user: "@alice:example.com",
            content: {
                body: "cell",
                msgtype: MsgType.Text,
                format: "org.matrix.custom.html",
                formatted_body: formattedBody,
            },
        });

        const { getByLabelText } = renderTimelineEventEditor(cli, { mxEvent });
        const content = JSON.parse((getByLabelText("Event Content") as HTMLTextAreaElement).value);
        expect(content).toMatchObject({
            "format": "org.matrix.custom.html",
            "formatted_body": `* ${formattedBody}`,
            "m.new_content": {
                body: "cell",
                format: "org.matrix.custom.html",
                formatted_body: formattedBody,
            },
        });
    });

    it("should prefill the HTML formatting from the latest edit", () => {
        const cli = createTestClient();
        const mxEvent = mkEvent({
            event: true,
            type: EventType.RoomMessage,
            room: "!roomId",
            user: "@alice:example.com",
            content: {
                "body": " * edited",
                "msgtype": MsgType.Text,
                "format": "org.matrix.custom.html",
                "formatted_body": "* <b>fallback</b>",
                "m.new_content": {
                    body: "edited",
                    msgtype: MsgType.Text,
                    format: "org.matrix.custom.html",
                    formatted_body: "<b>edited</b>",
                },
                "m.relates_to": { rel_type: "m.replace", event_id: "$original" },
            },
        });

        const { getByLabelText } = renderTimelineEventEditor(cli, { mxEvent });
        const content = JSON.parse((getByLabelText("Event Content") as HTMLTextAreaElement).value);
        expect(content["formatted_body"]).toBe("* <b>edited</b>");
        expect(content["m.new_content"]["formatted_body"]).toBe("<b>edited</b>");
        expect(content["m.relates_to"]["event_id"]).toBe("$original");
    });

    describe("thread context", () => {
        it("should pre-populate a thread relationship", () => {
            const cli = createTestClient();
            const { asFragment } = renderTimelineEventEditor(cli, {
                threadRootId: "$this_is_a_thread_id",
            });
            expect(asFragment()).toMatchSnapshot();
        });
    });
});
