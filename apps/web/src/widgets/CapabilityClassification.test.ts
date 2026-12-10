/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, it, expect } from "vitest";
import { EventDirection, WidgetEventCapability } from "matrix-widget-api";
import { EventType } from "matrix-js-sdk/src/matrix";
import { CapabilityGroup } from "@element-hq/web-shared-components";

import { CapabilityRisk, classifyCapability } from "./CapabilityClassification";

const { Send, Receive } = EventDirection;

describe("classifyCapability", () => {
    it("rates sending an event as riskier than seeing it", () => {
        const redaction = (direction: EventDirection): string =>
            WidgetEventCapability.forRoomEvent(direction, EventType.RoomRedaction).raw;

        expect(classifyCapability(redaction(Send))).toEqual({
            group: CapabilityGroup.Messages,
            risk: CapabilityRisk.High,
        });
        expect(classifyCapability(redaction(Receive))).toEqual({
            group: CapabilityGroup.Messages,
            risk: CapabilityRisk.Low,
        });
    });

    it("groups call encryption keys with calls, even when sent to-device", () => {
        const keys = WidgetEventCapability.forToDeviceEvent(Send, EventType.CallEncryptionKeysPrefix).raw;
        const other = WidgetEventCapability.forToDeviceEvent(Send, "org.example").raw;

        expect(classifyCapability(keys).group).toBe(CapabilityGroup.Calls);
        expect(classifyCapability(other).group).toBe(CapabilityGroup.Other);
    });

    it.each([
        ["room account data", WidgetEventCapability.forRoomAccountData(Receive, "org.example").raw, CapabilityRisk.Low],
        ["custom events", WidgetEventCapability.forRoomEvent(Send, "org.example").raw, CapabilityRisk.Medium],
        ["unrecognised capabilities", "org.example.unknown", CapabilityRisk.Medium],
    ])("puts %s in the other group", (_, capability, risk) => {
        expect(classifyCapability(capability)).toEqual({ group: CapabilityGroup.Other, risk });
    });

    it("rates reaching every room as riskier than reaching one room", () => {
        expect(classifyCapability("org.matrix.msc2762.timeline:*")).toEqual({
            group: CapabilityGroup.Rooms,
            risk: CapabilityRisk.High,
        });
        expect(classifyCapability("org.matrix.msc2762.timeline:!room:example.com")).toEqual({
            group: CapabilityGroup.Rooms,
            risk: CapabilityRisk.Medium,
        });
    });
});
