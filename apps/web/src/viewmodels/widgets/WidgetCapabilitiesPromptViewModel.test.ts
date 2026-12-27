/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, vi } from "vitest";
import { stubClient, tearDownAfterTest } from "test-utils";
import { MatrixCapabilities, WidgetKind } from "matrix-widget-api";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { WidgetCapabilitiesPromptViewModel } from "./WidgetCapabilitiesPromptViewModel";

const TIMELINE_ANY = "org.matrix.msc2762.timeline:*";
const TIMELINE_ROOM = "org.matrix.msc2762.timeline:!room:example.com";
const RECEIVE_MESSAGES = "org.matrix.msc2762.receive.event:m.room.message";
const RECEIVE_MEMBER = "org.matrix.msc2762.receive.state_event:m.room.member#@user:example.com";
const CUSTOM_STATE = "org.matrix.msc2762.receive.state_event:org.example.state#key";

describe("WidgetCapabilitiesPromptViewModel", () => {
    const onFinished = vi.fn();
    let client: MatrixClient;

    beforeEach(() => {
        client = stubClient();
        onFinished.mockClear();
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

    it("lists timeline capabilities last, and each group alphabetically", () => {
        const vm = createViewModel([
            TIMELINE_ANY,
            RECEIVE_MESSAGES,
            TIMELINE_ROOM,
            MatrixCapabilities.MSC2931Navigate,
            RECEIVE_MEMBER,
        ]);

        expect(vm.getSnapshot().capabilities.map((c) => c.id)).toEqual([
            RECEIVE_MESSAGES,
            RECEIVE_MEMBER,
            MatrixCapabilities.MSC2931Navigate,
            TIMELINE_ROOM,
            TIMELINE_ANY,
        ]);
    });

    it("starts with every capability approved and the selection remembered", () => {
        const vm = createViewModel([RECEIVE_MESSAGES, MatrixCapabilities.MSC2931Navigate]);

        expect(vm.getSnapshot().capabilities.every((c) => c.approved)).toBe(true);
        expect(vm.getSnapshot().rememberSelection).toBe(true);
    });

    it("describes each capability, with a description only where one exists", () => {
        const vm = createViewModel([RECEIVE_MESSAGES, CUSTOM_STATE]);
        const [messages, custom] = vm.getSnapshot().capabilities;

        expect(custom.label).toBeTruthy();
        expect(custom.description).toBeTruthy();
        expect(messages.label).toBeTruthy();
        expect(messages.description).toBeUndefined();
    });

    it("uses the given description, capability text and remember label", () => {
        const vm = tearDownAfterTest(
            new WidgetCapabilitiesPromptViewModel({
                requestedCapabilities: new Set(["camera"]),
                widgetKind: WidgetKind.Room,
                onFinished,
                client,
                description: "Custom description",
                getCapabilityText: (capability) => ({ primary: `Custom ${capability}` }),
                rememberLabel: "Custom remember",
            }),
        );

        expect(vm.getSnapshot()).toEqual({
            capabilities: [{ id: "camera", label: "Custom camera", description: undefined, approved: true }],
            rememberSelection: true,
            intro: "Custom description",
            rememberLabel: "Custom remember",
        });
    });

    it("toggles a single capability", () => {
        const vm = createViewModel([RECEIVE_MESSAGES, MatrixCapabilities.MSC2931Navigate]);

        vm.toggleCapability(RECEIVE_MESSAGES);
        expect(vm.getSnapshot().capabilities.map((c) => [c.id, c.approved])).toEqual([
            [RECEIVE_MESSAGES, false],
            [MatrixCapabilities.MSC2931Navigate, true],
        ]);

        vm.toggleCapability(RECEIVE_MESSAGES);
        expect(vm.getSnapshot().capabilities.every((c) => c.approved)).toBe(true);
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
