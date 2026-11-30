/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach } from "vitest";
import { render } from "test-utils-rtl";
import { stubClient } from "test-utils";
import React from "react";
import { type Capability, EventDirection, WidgetEventCapability, WidgetKind } from "matrix-widget-api";
import { MsgType } from "matrix-js-sdk/src/matrix";

import { CapabilityText } from "./CapabilityText";

/** Render the primary text for a capability and return it as plain text. */
function primaryText(capability: Capability, kind: WidgetKind): string {
    const { container } = render(<>{CapabilityText.for(capability, kind).primary}</>);
    return container.textContent ?? "";
}

const { Send, Receive } = EventDirection;

describe("CapabilityText", () => {
    beforeEach(() => {
        stubClient();
    });

    describe("room messages", () => {
        it.each([
            [undefined, Send, WidgetKind.Room, "Send messages as you in this room"],
            [undefined, Receive, WidgetKind.Account, "See messages posted to your active room"],
            [MsgType.Text, Send, WidgetKind.Room, "Send text messages as you in this room"],
            [MsgType.Text, Receive, WidgetKind.Account, "See text messages posted to your active room"],
            [MsgType.Emote, Send, WidgetKind.Modal, "Send emotes as you in your active room"],
            [MsgType.Emote, Receive, WidgetKind.Room, "See emotes posted to this room"],
            [MsgType.Image, Send, WidgetKind.Room, "Send images as you in this room"],
            [MsgType.Image, Receive, WidgetKind.Account, "See images posted to your active room"],
            [MsgType.Video, Send, WidgetKind.Account, "Send videos as you in your active room"],
            [MsgType.Video, Receive, WidgetKind.Room, "See videos posted to this room"],
            [MsgType.File, Send, WidgetKind.Room, "Send general files as you in this room"],
            [MsgType.File, Receive, WidgetKind.Account, "See general files posted to your active room"],
        ])("describes msgtype %s (%s, %s widget)", (msgtype, direction, kind, expected) => {
            const cap = WidgetEventCapability.forRoomMessageEvent(direction, msgtype).raw;
            expect(primaryText(cap, kind)).toBe(expected);
        });

        it.each([
            [Send, WidgetKind.Room, "Send org.example.custom messages as you in this room"],
            [Send, WidgetKind.Account, "Send org.example.custom messages as you in your active room"],
            [Receive, WidgetKind.Room, "See org.example.custom messages posted to this room"],
            [Receive, WidgetKind.Account, "See org.example.custom messages posted to your active room"],
        ])("names an unknown msgtype (%s, %s widget)", (direction, kind, expected) => {
            const cap = WidgetEventCapability.forRoomMessageEvent(direction, "org.example.custom").raw;
            expect(primaryText(cap, kind)).toBe(expected);
        });
    });

    describe("other events", () => {
        it.each([
            [Send, WidgetKind.Room, "Send org.example.custom events as you in this room"],
            [Send, WidgetKind.Account, "Send org.example.custom events as you in your active room"],
            [Receive, WidgetKind.Room, "See org.example.custom events posted to this room"],
            [Receive, WidgetKind.Account, "See org.example.custom events posted to your active room"],
        ])("names an unknown event type (%s, %s widget)", (direction, kind, expected) => {
            const cap = WidgetEventCapability.forRoomEvent(direction, "org.example.custom").raw;
            expect(primaryText(cap, kind)).toBe(expected);
        });

        it("names an unknown state event type with its state key", () => {
            const cap = WidgetEventCapability.forStateEvent(Receive, "org.example.custom", "key").raw;
            const result = CapabilityText.for(cap, WidgetKind.Room);
            expect(primaryText(cap, WidgetKind.Room)).toBe("See org.example.custom events posted to this room");
            expect(result.byline).toBe("with state key key");
        });

        it("describes a known state event without a byline", () => {
            const cap = WidgetEventCapability.forStateEvent(Send, "m.room.topic").raw;
            expect(CapabilityText.for(cap, WidgetKind.Room)).toEqual({ primary: "Change the topic of this room" });
        });
    });

    it("names an unknown capability", () => {
        expect(primaryText("org.example.capability", WidgetKind.Room)).toBe("The org.example.capability capability");
    });
});
