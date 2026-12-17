/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { WidgetKind } from "matrix-widget-api";
import { stubClient } from "test-utils";

import { startListening, stopListening } from "./ScalarMessaging";
import SdkConfig from "./SdkConfig";
import { IntegrationManagers } from "./integrations/IntegrationManagers";
import { SDKContextClass } from "./contexts/SDKContextClass";
import { ElementWidget } from "./stores/widgets/WidgetMessaging";
import WidgetUtils, { type UserWidget } from "./utils/WidgetUtils";

describe("ScalarMessaging", () => {
    const roomId = "!room:example.org";
    const managerOrigin = "https://manager.example";
    let client: MatrixClient;

    /** Delivers a request as if posted by the integration manager, returning what it was sent back. */
    const request = async (data: Record<string, unknown>, origin = managerOrigin): Promise<unknown> => {
        const postMessage = vi.fn();
        const event = new MessageEvent("message", { origin, data: { room_id: roomId, ...data } });
        Object.defineProperty(event, "source", { value: { postMessage } });
        window.dispatchEvent(event);
        await vi.waitFor(() => expect(postMessage).toHaveBeenCalled());
        return postMessage.mock.calls[0][0];
    };

    beforeEach(() => {
        localStorage.clear();
        client = stubClient();
        SdkConfig.put({
            integrations_ui_url: `${managerOrigin}/ui`,
            integrations_rest_url: `${managerOrigin}/api`,
        });
        IntegrationManagers.sharedInstance().startWatching();
        vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId").mockReturnValue(roomId);
        startListening();
    });

    afterEach(() => {
        stopListening();
        IntegrationManagers.sharedInstance().stopWatching();
        SdkConfig.reset();
        vi.restoreAllMocks();
    });

    describe("widgets added on behalf of the integration manager", () => {
        const widget = new ElementWidget({
            id: "wid",
            creatorUserId: "@user:example.org",
            type: "m.custom",
            url: "https://widget.example/",
        });
        const store = SDKContextClass.instance.widgetPermissionStore;
        const setWidgetRequest = {
            action: "set_widget",
            widget_id: widget.id,
            type: widget.type,
            url: widget.templateUrl,
        };

        beforeEach(() => {
            vi.spyOn(SDKContextClass.instance, "client", "get").mockReturnValue(client);
        });

        it("should be permitted to load without asking when set by the manager this app is configured with", async () => {
            const setRoomWidget = vi.spyOn(WidgetUtils, "setRoomWidget").mockResolvedValue();

            await request(setWidgetRequest);

            expect(setRoomWidget).toHaveBeenCalled();
            expect(store.hasLoadPermission(widget, WidgetKind.Room, roomId)).toBe(true);
            // Only where it was added
            expect(store.hasLoadPermission(widget, WidgetKind.Room, "!other:example.org")).toBe(false);
            expect(store.hasLoadPermission(widget, WidgetKind.Account)).toBe(false);
        });

        it("should be permitted to load without asking when added to the user's account", async () => {
            const setUserWidget = vi.spyOn(WidgetUtils, "setUserWidget").mockResolvedValue();

            await request({ ...setWidgetRequest, userWidget: true });

            expect(setUserWidget).toHaveBeenCalled();
            expect(store.hasLoadPermission(widget, WidgetKind.Account)).toBe(true);
            expect(store.hasLoadPermission(widget, WidgetKind.Room, roomId)).toBe(false);
        });

        it("should not be permitted to load without asking when a widget is removed", async () => {
            vi.spyOn(WidgetUtils, "setRoomWidget").mockResolvedValue();

            await request({ ...setWidgetRequest, url: null });

            expect(store.hasLoadPermission(widget, WidgetKind.Room, roomId)).toBe(false);
        });

        it("should not be permitted to load without asking when set by a manager the homeserver chose", async () => {
            // The user's account data, which the homeserver controls, names another manager, which takes priority
            const otherOrigin = "https://attacker.example";
            vi.spyOn(WidgetUtils, "getIntegrationManagerWidgets").mockReturnValue([
                {
                    id: "manager",
                    content: {
                        type: "m.integration_manager",
                        url: `${otherOrigin}/ui`,
                        data: { api_url: otherOrigin },
                    },
                } as unknown as UserWidget,
            ]);
            IntegrationManagers.sharedInstance().stopWatching();
            IntegrationManagers.sharedInstance().startWatching();
            const setRoomWidget = vi.spyOn(WidgetUtils, "setRoomWidget").mockResolvedValue();

            await request(setWidgetRequest, otherOrigin);

            // The widget is still added, as before, but the user is asked before it loads
            expect(setRoomWidget).toHaveBeenCalled();
            expect(store.hasLoadPermission(widget, WidgetKind.Room, roomId)).toBe(false);
        });

        it("should not be permitted to load without asking when sent as a state event", async () => {
            const sendStateEvent = vi.spyOn(client, "sendStateEvent").mockResolvedValue({ event_id: "$event" });

            await request({
                action: "send_event",
                type: "im.vector.modular.widgets",
                state_key: widget.id,
                content: { type: widget.type, url: widget.templateUrl },
            });

            // Only widgets set as such are ones the user picked: arbitrary events are not looked into
            expect(sendStateEvent).toHaveBeenCalled();
            expect(store.hasLoadPermission(widget, WidgetKind.Room, roomId)).toBe(false);
        });
    });
});
