/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, vi } from "vitest";
import { render } from "test-utils-rtl";
import { stubClient } from "test-utils";
import React from "react";
import {
    type Capability,
    EventDirection,
    MatrixCapabilities,
    WidgetEventCapability,
    WidgetKind,
} from "matrix-widget-api";
import { MsgType } from "matrix-js-sdk/src/matrix";

import { type CapabilityLimitedMatrixClient, CapabilityText, type TranslatedCapabilityText } from "./CapabilityText";

const { Send, Receive } = EventDirection;

let client: CapabilityLimitedMatrixClient;

/** Render the primary text for a capability and return it as plain text. */
function primaryText(capability: Capability, kind: WidgetKind): string {
    const { container } = render(<>{CapabilityText.for(capability, kind, client).primary}</>);
    return container.textContent ?? "";
}

/**
 * Assert that a capability has its own translated text rather than the generic fallback. The fallbacks name the
 * raw type in bold, so they render as a React element containing the type.
 */
function expectTranslated(result: TranslatedCapabilityText, rawType: string): void {
    expect(typeof result.primary).toBe("string");
    expect(result.primary).not.toContain(rawType);
    expect(result.primary).not.toContain("widget|capability|");
    expect(result.byline).toBeUndefined();
}

/**
 * Assert that every widget kind and direction has translated text for an event, that send and receive differ, and
 * that room widgets get different text to other widgets.
 */
function expectTranslatedEvent(makeCap: (direction: EventDirection) => string, rawType: string): void {
    for (const direction of [Send, Receive]) {
        const roomText = CapabilityText.for(makeCap(direction), WidgetKind.Room, client);
        const accountText = CapabilityText.for(makeCap(direction), WidgetKind.Account, client);
        const modalText = CapabilityText.for(makeCap(direction), WidgetKind.Modal, client);
        expectTranslated(roomText, rawType);
        expectTranslated(accountText, rawType);
        expect(modalText).toEqual(accountText);
        expect(roomText.primary).not.toEqual(accountText.primary);
    }
    expect(CapabilityText.for(makeCap(Send), WidgetKind.Room, client).primary).not.toEqual(
        CapabilityText.for(makeCap(Receive), WidgetKind.Room, client).primary,
    );
}

describe("CapabilityText", () => {
    beforeEach(() => {
        client = stubClient();
    });

    describe("room messages", () => {
        it("has text for all messages", () => {
            expectTranslatedEvent((direction) => WidgetEventCapability.forRoomMessageEvent(direction).raw, "m.room");
        });

        it.each([
            MsgType.Text,
            MsgType.Emote,
            MsgType.Notice,
            MsgType.Image,
            MsgType.Video,
            MsgType.Audio,
            MsgType.File,
            MsgType.Location,
        ])("has text for msgtype %s", (msgtype) => {
            expectTranslatedEvent(
                (direction) => WidgetEventCapability.forRoomMessageEvent(direction, msgtype).raw,
                msgtype,
            );
        });

        it("groups media msgtypes together", () => {
            const texts = [MsgType.Image, MsgType.Video, MsgType.Audio, MsgType.File].map(
                (msgtype) =>
                    CapabilityText.for(
                        WidgetEventCapability.forRoomMessageEvent(Send, msgtype).raw,
                        WidgetKind.Room,
                        client,
                    ).primary,
            );
            expect(new Set(texts).size).toBe(1);
        });

        it.each([Send, Receive])("names an unknown msgtype (%s)", (direction) => {
            const cap = WidgetEventCapability.forRoomMessageEvent(direction, "org.example.custom").raw;
            expect(primaryText(cap, WidgetKind.Room)).toContain("org.example.custom");
            expect(primaryText(cap, WidgetKind.Account)).toContain("org.example.custom");
        });
    });

    describe("state events", () => {
        it.each([
            "m.room.topic",
            "m.room.name",
            "m.room.avatar",
            "m.room.member",
            "m.room.power_levels",
            "m.room.join_rules",
            "m.room.canonical_alias",
            "m.room.history_visibility",
            "m.room.guest_access",
            "m.room.encryption",
            "m.room.pinned_events",
            "m.room.server_acl",
            "m.room.tombstone",
            "m.room.third_party_invite",
            "m.space.child",
            "m.space.parent",
            "m.policy.rule.user",
            "m.policy.rule.room",
            "m.policy.rule.server",
            "m.beacon_info",
            "org.matrix.msc3672.beacon_info",
            "org.matrix.msc3401.call",
            "org.matrix.msc4143.rtc.slot",
            "org.matrix.msc3401.call.member",
        ])("has text for %s", (eventType) => {
            expectTranslatedEvent(
                (direction) => WidgetEventCapability.forStateEvent(direction, eventType, "key").raw,
                eventType,
            );
        });

        it("has text for seeing m.room.create but names sending it", () => {
            const receiveCap = WidgetEventCapability.forStateEvent(Receive, "m.room.create").raw;
            const sendCap = WidgetEventCapability.forStateEvent(Send, "m.room.create").raw;
            expectTranslated(CapabilityText.for(receiveCap, WidgetKind.Room, client), "m.room.create");
            expect(primaryText(sendCap, WidgetKind.Room)).toContain("m.room.create");
        });

        it("names an unknown state event type with its state key", () => {
            const cap = WidgetEventCapability.forStateEvent(Receive, "org.example.custom", "key").raw;
            expect(primaryText(cap, WidgetKind.Room)).toContain("org.example.custom");
            const { container } = render(<>{CapabilityText.for(cap, WidgetKind.Room, client).byline}</>);
            expect(container.querySelector("code")).toHaveTextContent("key");
        });

        it("says when the state key is empty", () => {
            const cap = WidgetEventCapability.forStateEvent(Receive, "org.example.custom", "").raw;
            expect(CapabilityText.for(cap, WidgetKind.Room, client).byline).toBe("with an empty state key");
        });
    });

    describe("timeline events", () => {
        it.each([
            "m.sticker",
            "m.room.redaction",
            "m.reaction",
            "m.room.encrypted",
            "m.call.invite",
            "m.call.candidates",
            "m.call.answer",
            "m.call.hangup",
            "m.call.reject",
            "m.call.select_answer",
            "m.call.negotiate",
            "m.call.sdp_stream_metadata_changed",
            "org.matrix.call.sdp_stream_metadata_changed",
            "org.matrix.msc4143.rtc.member",
            "m.rtc.member",
            "org.matrix.msc4075.call.notify",
            "org.matrix.msc4075.rtc.notification",
            "org.matrix.msc4310.rtc.decline",
            "m.poll.start",
            "org.matrix.msc3381.poll.start",
            "m.poll.response",
            "org.matrix.msc3381.poll.response",
            "m.poll.end",
            "org.matrix.msc3381.poll.end",
            "m.beacon",
            "org.matrix.msc3672.beacon",
        ])("has text for %s", (eventType) => {
            expectTranslatedEvent(
                (direction) => WidgetEventCapability.forRoomEvent(direction, eventType).raw,
                eventType,
            );
        });

        it.each([Send, Receive])("names an unknown event type (%s)", (direction) => {
            const cap = WidgetEventCapability.forRoomEvent(direction, "org.example.custom").raw;
            expect(primaryText(cap, WidgetKind.Room)).toContain("org.example.custom");
            expect(primaryText(cap, WidgetKind.Account)).toContain("org.example.custom");
        });
    });

    it.each([
        MatrixCapabilities.AlwaysOnScreen,
        MatrixCapabilities.StickerSending,
        MatrixCapabilities.RequiresClient,
        MatrixCapabilities.Screenshots,
        MatrixCapabilities.MSC2931Navigate,
        MatrixCapabilities.MSC3846TurnServers,
        MatrixCapabilities.MSC3973UserDirectorySearch,
        MatrixCapabilities.MSC4039UploadFile,
        MatrixCapabilities.MSC4039DownloadFile,
        MatrixCapabilities.MSC4157SendDelayedEvent,
        MatrixCapabilities.MSC4157UpdateDelayedEvent,
        MatrixCapabilities.MSC4407SendStickyEvent,
        MatrixCapabilities.MSC4407ReceiveStickyEvent,
        MatrixCapabilities.MSC4515RtcTransports,
        MatrixCapabilities.MSC4533RtcLivekitGetToken,
        MatrixCapabilities.MSC4533RtcLivekitDelegateDelayedLeave,
    ])("has text for the %s capability", (capability) => {
        expectTranslated(CapabilityText.for(capability, WidgetKind.Room, client), capability);
        expectTranslated(CapabilityText.for(capability, WidgetKind.Account, client), capability);
    });

    describe("timeline capabilities", () => {
        it("has text for any room", () => {
            expect(primaryText("org.matrix.msc2762.timeline:*", WidgetKind.Room)).not.toContain("widget|capability|");
        });

        it("names a specific room the client knows", () => {
            expect(primaryText("org.matrix.msc2762.timeline:!room:example.com", WidgetKind.Room)).toContain("My room");
            expect(client.getRoom).toHaveBeenCalledWith("!room:example.com");
        });

        it("shows the room ID of a room the client does not know", () => {
            vi.mocked(client.getRoom).mockReturnValue(null);
            expect(primaryText("org.matrix.msc2762.timeline:!room:example.com", WidgetKind.Room)).toContain(
                "!room:example.com",
            );
        });
    });

    it("names an unknown capability", () => {
        expect(primaryText("org.example.capability", WidgetKind.Room)).toContain("org.example.capability");
    });
});
