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
import {
    type Capability,
    EventDirection,
    MatrixCapabilities,
    WidgetEventCapability,
    WidgetKind,
} from "matrix-widget-api";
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
            [MsgType.Image, Send, WidgetKind.Room, "Send files and media as you in this room"],
            [MsgType.Image, Receive, WidgetKind.Account, "See files and media posted to your active room"],
            [MsgType.Video, Send, WidgetKind.Account, "Send files and media as you in your active room"],
            [MsgType.Video, Receive, WidgetKind.Room, "See files and media posted to this room"],
            [MsgType.Audio, Send, WidgetKind.Room, "Send files and media as you in this room"],
            [MsgType.Audio, Receive, WidgetKind.Room, "See files and media posted to this room"],
            [MsgType.File, Send, WidgetKind.Room, "Send files and media as you in this room"],
            [MsgType.File, Receive, WidgetKind.Account, "See files and media posted to your active room"],
            [MsgType.Notice, Send, WidgetKind.Room, "Send notices as you in this room"],
            [MsgType.Notice, Receive, WidgetKind.Account, "See notices posted to your active room"],
            [MsgType.Location, Send, WidgetKind.Account, "Send locations as you in your active room"],
            [MsgType.Location, Receive, WidgetKind.Room, "See locations posted to this room"],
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

    describe("state events", () => {
        it.each([
            [
                "m.room.power_levels",
                "Change the permissions of users in this room",
                "See the permissions of users in this room",
            ],
            ["m.room.join_rules", "Change who can join this room", "See who can join this room"],
            ["m.room.canonical_alias", "Change the main address of this room", "See the main address of this room"],
            [
                "m.room.history_visibility",
                "Change who can read the history of this room",
                "See who can read the history of this room",
            ],
            [
                "m.room.guest_access",
                "Change whether guests can join this room",
                "See whether guests can join this room",
            ],
            [
                "m.room.encryption",
                "Change the encryption settings of this room",
                "See the encryption settings of this room",
            ],
            ["m.room.pinned_events", "Pin and unpin messages in this room", "See pinned messages in this room"],
            [
                "m.room.server_acl",
                "Change which servers can take part in this room",
                "See which servers can take part in this room",
            ],
            ["m.room.tombstone", "Upgrade this room", "See when this room is upgraded"],
            [
                "m.room.third_party_invite",
                "Invite people to this room by email",
                "See invites to this room sent by email",
            ],
            ["m.space.child", "Add or remove rooms in this space", "See the rooms in this space"],
            ["m.space.parent", "Change which spaces this room belongs to", "See which spaces this room belongs to"],
            ["m.policy.rule.user", "Add or remove moderation rules in this room", "See moderation rules in this room"],
            ["m.policy.rule.room", "Add or remove moderation rules in this room", "See moderation rules in this room"],
            [
                "m.policy.rule.server",
                "Add or remove moderation rules in this room",
                "See moderation rules in this room",
            ],
            ["m.beacon_info", "Share your live location in this room", "See live locations shared in this room"],
            [
                "org.matrix.msc3672.beacon_info",
                "Share your live location in this room",
                "See live locations shared in this room",
            ],
            ["org.matrix.msc3401.call", "Start and end calls in this room", "See calls in this room"],
            ["org.matrix.msc4143.rtc.slot", "Start and end calls in this room", "See calls in this room"],
            [
                "org.matrix.msc3401.call.member",
                "Join and leave calls as you in this room",
                "See who is in calls in this room",
            ],
        ])("describes %s", (eventType, sendText, receiveText) => {
            const sendCap = WidgetEventCapability.forStateEvent(Send, eventType, "key").raw;
            const receiveCap = WidgetEventCapability.forStateEvent(Receive, eventType).raw;
            expect(CapabilityText.for(sendCap, WidgetKind.Room)).toEqual({ primary: sendText });
            expect(CapabilityText.for(receiveCap, WidgetKind.Room)).toEqual({ primary: receiveText });
        });

        it.each([
            [Send, "m.room.power_levels", "Change the permissions of users in your active room"],
            [Receive, "m.room.join_rules", "See who can join your active room"],
            [Send, "m.space.child", "Add or remove rooms in your active space"],
        ])("describes a %s %s capability for a non-room widget", (direction, eventType, expected) => {
            const cap = WidgetEventCapability.forStateEvent(direction, eventType).raw;
            expect(primaryText(cap, WidgetKind.Account)).toBe(expected);
        });

        it("describes seeing m.room.create but names sending it", () => {
            const receiveCap = WidgetEventCapability.forStateEvent(Receive, "m.room.create").raw;
            const sendCap = WidgetEventCapability.forStateEvent(Send, "m.room.create").raw;
            expect(primaryText(receiveCap, WidgetKind.Room)).toBe("See how this room was created");
            expect(primaryText(sendCap, WidgetKind.Room)).toBe("Send m.room.create events as you in this room");
        });
    });

    describe("timeline events", () => {
        it.each([
            ["m.room.redaction", "Remove messages as you in this room", "See when messages are removed in this room"],
            ["m.reaction", "React to messages as you in this room", "See reactions in this room"],
            ["m.room.encrypted", "Send encrypted messages as you in this room", "See encrypted messages in this room"],
            ["m.call.invite", "Make and answer calls as you in this room", "See calls in this room"],
            ["m.call.hangup", "Make and answer calls as you in this room", "See calls in this room"],
            [
                "org.matrix.msc4143.rtc.member",
                "Join and leave calls as you in this room",
                "See who is in calls in this room",
            ],
            ["m.rtc.member", "Join and leave calls as you in this room", "See who is in calls in this room"],
            [
                "org.matrix.msc4075.rtc.notification",
                "Notify people of calls as you in this room",
                "See call notifications in this room",
            ],
            [
                "org.matrix.msc4310.rtc.decline",
                "Decline calls as you in this room",
                "See when calls are declined in this room",
            ],
            ["m.poll.start", "Start polls as you in this room", "See polls in this room"],
            ["org.matrix.msc3381.poll.start", "Start polls as you in this room", "See polls in this room"],
            ["m.poll.response", "Vote in polls as you in this room", "See votes in polls in this room"],
            ["m.poll.end", "End polls as you in this room", "See when polls end in this room"],
            ["m.beacon", "Share your live location in this room", "See live locations shared in this room"],
        ])("describes %s", (eventType, sendText, receiveText) => {
            const sendCap = WidgetEventCapability.forRoomEvent(Send, eventType).raw;
            const receiveCap = WidgetEventCapability.forRoomEvent(Receive, eventType).raw;
            expect(CapabilityText.for(sendCap, WidgetKind.Room)).toEqual({ primary: sendText });
            expect(CapabilityText.for(receiveCap, WidgetKind.Room)).toEqual({ primary: receiveText });
        });

        it("describes a timeline event for a non-room widget", () => {
            const cap = WidgetEventCapability.forRoomEvent(Send, "m.reaction").raw;
            expect(primaryText(cap, WidgetKind.Account)).toBe("React to messages as you in your active room");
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

    it.each([
        [MatrixCapabilities.MSC4039UploadFile, "Upload files to the media repository"],
        [MatrixCapabilities.Screenshots, "Share screenshots of itself"],
        [MatrixCapabilities.RequiresClient, "Stay in the room instead of opening in a separate tab"],
        [MatrixCapabilities.MSC3846TurnServers, "Use your homeserver's servers to connect calls"],
        [MatrixCapabilities.MSC3973UserDirectorySearch, "Search the user directory"],
        [MatrixCapabilities.MSC4157SendDelayedEvent, "Schedule events to be sent as you later"],
        [MatrixCapabilities.MSC4157UpdateDelayedEvent, "Change or cancel events scheduled to be sent as you"],
        [MatrixCapabilities.MSC4407SendStickyEvent, "Send temporary status updates as you"],
        [MatrixCapabilities.MSC4407ReceiveStickyEvent, "See temporary status updates from other people"],
        [MatrixCapabilities.MSC4515RtcTransports, "See which call services your homeserver offers"],
        [MatrixCapabilities.MSC4533RtcLivekitGetToken, "Connect to your homeserver's call service as you"],
        [
            MatrixCapabilities.MSC4533RtcLivekitDelegateDelayedLeave,
            "Ask your homeserver's call service to remove you from calls if you disconnect",
        ],
    ])("describes the %s capability", (capability, expected) => {
        expect(CapabilityText.for(capability, WidgetKind.Room)).toEqual({ primary: expected });
    });

    it("names an unknown capability", () => {
        expect(primaryText("org.example.capability", WidgetKind.Room)).toBe("The org.example.capability capability");
    });
});
