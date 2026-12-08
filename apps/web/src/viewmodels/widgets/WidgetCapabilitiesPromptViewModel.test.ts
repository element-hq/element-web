/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { stubClient, tearDownAfterTest } from "test-utils";
import { MatrixCapabilities, WidgetKind } from "matrix-widget-api";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { CapabilityGroup, type WidgetCapabilitiesPromptCapability } from "@element-hq/web-shared-components";

import { WidgetCapabilitiesPromptViewModel } from "./WidgetCapabilitiesPromptViewModel";
import SdkConfig from "../../SdkConfig";

const TIMELINE_ANY = "org.matrix.msc2762.timeline:*";
const TIMELINE_ROOM = "org.matrix.msc2762.timeline:!room:example.com";
const RECEIVE_MESSAGES = "org.matrix.msc2762.receive.event:m.room.message";
const RECEIVE_REACTIONS = "org.matrix.msc2762.receive.event:m.reaction";
const RECEIVE_MEMBER = "org.matrix.msc2762.receive.state_event:m.room.member#@user:example.com";
const RECEIVE_TOPIC = "org.matrix.msc2762.receive.state_event:m.room.topic";
const SEND_POWER_LEVELS = "org.matrix.msc2762.send.state_event:m.room.power_levels";
const CUSTOM_STATE = "org.matrix.msc2762.receive.state_event:org.example.state#key";

describe("WidgetCapabilitiesPromptViewModel", () => {
    const onFinished = vi.fn();
    let client: MatrixClient;

    beforeEach(() => {
        client = stubClient();
        onFinished.mockClear();
    });

    afterEach(() => {
        SdkConfig.reset();
    });

    function createViewModel(capabilities: string[]): WidgetCapabilitiesPromptViewModel {
        return tearDownAfterTest(
            new WidgetCapabilitiesPromptViewModel({
                requestedCapabilities: new Set(capabilities),
                widgetKind: WidgetKind.Room,
                onFinished,
                client,
            }),
        );
    }

    function allCapabilities(vm: WidgetCapabilitiesPromptViewModel): WidgetCapabilitiesPromptCapability[] {
        return vm.getSnapshot().groups.flatMap((group) => group.capabilities);
    }

    function groupedIds(vm: WidgetCapabilitiesPromptViewModel): Record<string, string[]> {
        return Object.fromEntries(vm.getSnapshot().groups.map((g) => [g.id, g.capabilities.map((c) => c.id)]));
    }

    it("orders groups by their riskiest capability", () => {
        const vm = createViewModel([
            RECEIVE_MESSAGES,
            RECEIVE_TOPIC,
            MatrixCapabilities.MSC2931Navigate,
            RECEIVE_MEMBER,
            SEND_POWER_LEVELS,
            TIMELINE_ANY,
        ]);

        // Equally risky groups keep their usual order.
        expect(vm.getSnapshot().groups.map((g) => g.id)).toEqual([
            CapabilityGroup.RoomSettings,
            CapabilityGroup.Rooms,
            CapabilityGroup.General,
            CapabilityGroup.People,
            CapabilityGroup.Messages,
        ]);
    });

    it("orders capabilities within a group by risk, then alphabetically", () => {
        const vm = createViewModel([
            RECEIVE_TOPIC,
            SEND_POWER_LEVELS,
            RECEIVE_REACTIONS,
            RECEIVE_MESSAGES,
            TIMELINE_ROOM,
            TIMELINE_ANY,
        ]);

        expect(groupedIds(vm)).toEqual({
            [CapabilityGroup.RoomSettings]: [SEND_POWER_LEVELS, RECEIVE_TOPIC],
            [CapabilityGroup.Messages]: [RECEIVE_REACTIONS, RECEIVE_MESSAGES],
            [CapabilityGroup.Rooms]: [TIMELINE_ANY, TIMELINE_ROOM],
        });
    });

    it("passes the configured brand to the view", () => {
        SdkConfig.put({ brand: "Test Brand" });
        const vm = createViewModel([CUSTOM_STATE]);

        expect(vm.getSnapshot().brand).toBe("Test Brand");
    });

    it("marks only high-risk capabilities", () => {
        const vm = createViewModel([SEND_POWER_LEVELS, RECEIVE_TOPIC, TIMELINE_ANY, TIMELINE_ROOM]);

        expect(Object.fromEntries(allCapabilities(vm).map((c) => [c.id, c.highRisk]))).toEqual({
            [SEND_POWER_LEVELS]: true,
            [RECEIVE_TOPIC]: false,
            [TIMELINE_ANY]: true,
            [TIMELINE_ROOM]: false,
        });
    });

    it("starts with every capability approved and the selection remembered", () => {
        const vm = createViewModel([RECEIVE_MESSAGES, MatrixCapabilities.MSC2931Navigate]);

        expect(allCapabilities(vm).every((c) => c.approved)).toBe(true);
        expect(vm.getSnapshot().rememberSelection).toBe(true);
    });

    it("describes each capability, with a description only where one exists", () => {
        const vm = createViewModel([RECEIVE_MESSAGES, CUSTOM_STATE]);
        const messages = allCapabilities(vm).find((c) => c.id === RECEIVE_MESSAGES);
        const custom = allCapabilities(vm).find((c) => c.id === CUSTOM_STATE);

        expect(custom?.label).toBeTruthy();
        expect(custom?.description).toBeTruthy();
        expect(messages?.label).toBeTruthy();
        expect(messages?.description).toBeUndefined();
    });

    it("toggles a single capability", () => {
        const vm = createViewModel([RECEIVE_MESSAGES, MatrixCapabilities.MSC2931Navigate]);

        vm.toggleCapability(RECEIVE_MESSAGES);
        expect(allCapabilities(vm).map((c) => [c.id, c.approved])).toEqual([
            [MatrixCapabilities.MSC2931Navigate, true],
            [RECEIVE_MESSAGES, false],
        ]);

        vm.toggleCapability(RECEIVE_MESSAGES);
        expect(allCapabilities(vm).every((c) => c.approved)).toBe(true);
    });

    it("finishes with the approved capabilities", () => {
        const vm = createViewModel([RECEIVE_MESSAGES, MatrixCapabilities.MSC2931Navigate]);

        vm.toggleCapability(RECEIVE_MESSAGES);
        vm.setRememberSelection(false);
        vm.approve();

        expect(onFinished).toHaveBeenCalledWith({ approved: [MatrixCapabilities.MSC2931Navigate], remember: false });
    });

    it("finishes with nothing approved when declining all", () => {
        const vm = createViewModel([RECEIVE_MESSAGES, MatrixCapabilities.MSC2931Navigate]);

        vm.declineAll();

        expect(onFinished).toHaveBeenCalledWith({ approved: [], remember: true });
    });
});
