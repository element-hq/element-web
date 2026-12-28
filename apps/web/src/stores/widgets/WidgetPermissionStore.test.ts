/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { type IWidget, Widget, WidgetKind } from "matrix-widget-api";
import { TestSDKContext, stubClient } from "test-utils";

import { OIDCState, WidgetPermissionStore, WidgetPermissionStoreEvent } from "./WidgetPermissionStore";
import { ModuleApi } from "../../modules/Api";
import SettingsStore from "../../settings/SettingsStore";
import { type SettingLevel } from "../../settings/SettingLevel";
import { ElementWidgetDriver } from "./ElementWidgetDriver";
import { WidgetType } from "../../widgets/WidgetType";
import { ElementWidget } from "./WidgetMessaging";
import ThemeWatcher from "../../settings/watchers/ThemeWatcher";

vi.mock("../../settings/SettingsStore");

describe("WidgetPermissionStore", () => {
    let widgetPermissionStore: WidgetPermissionStore;
    let mockClient: MatrixClient;
    const userId = "@alice:localhost";
    const roomId = "!room:localhost";
    const w = new Widget({
        id: "wid",
        creatorUserId: userId,
        type: "m.custom",
        url: "https://invalid.address.here",
    });
    const elementCallWidget = new Widget({
        id: "group_call",
        creatorUserId: "@alice:example.org",
        type: WidgetType.CALL.preferred,
        url: "https://call.element.io",
    });
    let settings: Record<string, any> = {}; // key value store

    beforeEach(() => {
        localStorage.clear();
        settings = {}; // clear settings
        vi.mocked(SettingsStore.getValue).mockImplementation((setting: string) => {
            return settings[setting];
        });
        vi.mocked(SettingsStore.setValue).mockImplementation(
            (settingName: string, roomId: string | null, level: SettingLevel, value: any): Promise<void> => {
                // the store doesn't use any specific level or room ID (room IDs are packed into keys in `value`)
                settings[settingName] = value;
                return Promise.resolve();
            },
        );
        mockClient = stubClient();
        const context = new TestSDKContext();
        context._client = mockClient;
        widgetPermissionStore = new WidgetPermissionStore(context);
    });

    it("should persist OIDCState.Allowed for a widget", () => {
        widgetPermissionStore.setOIDCState(w, WidgetKind.Account, roomId, OIDCState.Allowed);
        // check it remembered the value
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Account, roomId)).toEqual(OIDCState.Allowed);
    });

    it("should persist OIDCState.Denied for a widget", () => {
        widgetPermissionStore.setOIDCState(w, WidgetKind.Account, roomId, OIDCState.Denied);
        // check it remembered the value
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Account, roomId)).toEqual(OIDCState.Denied);
    });

    it("should update OIDCState for a widget", () => {
        widgetPermissionStore.setOIDCState(w, WidgetKind.Account, roomId, OIDCState.Allowed);
        widgetPermissionStore.setOIDCState(w, WidgetKind.Account, roomId, OIDCState.Denied);
        // check it remembered the latest value
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Account, roomId)).toEqual(OIDCState.Denied);
    });

    it("should scope the location for a widget when setting OIDC state", () => {
        // allow this widget for this room
        widgetPermissionStore.setOIDCState(w, WidgetKind.Room, roomId, OIDCState.Allowed);
        // check it remembered the value
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Room, roomId)).toEqual(OIDCState.Allowed);
        // check this is not the case for the entire account
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Account, roomId)).toEqual(OIDCState.Unknown);
    });
    it("is created once in SDKContextClass", () => {
        const context = new TestSDKContext();
        const store = context.widgetPermissionStore;
        expect(store).toBeDefined();
        const store2 = context.widgetPermissionStore;
        expect(store2).toStrictEqual(store);
    });
    it("does not remember the OIDC approval of element-call", async () => {
        new ElementWidgetDriver(elementCallWidget, WidgetKind.Room, true, roomId);
        expect(settings["widgetOpenIDPermissions"]).toBeUndefined();
    });

    it("should allow a widget that was denied before", () => {
        widgetPermissionStore.setOIDCState(w, WidgetKind.Room, roomId, OIDCState.Denied);
        widgetPermissionStore.setOIDCState(w, WidgetKind.Room, roomId, OIDCState.Allowed);
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Room, roomId)).toEqual(OIDCState.Allowed);
    });

    it("should never keep OIDC states in the settings, which may be synced to the homeserver", () => {
        widgetPermissionStore.setOIDCState(w, WidgetKind.Room, roomId, OIDCState.Allowed);
        expect(SettingsStore.setValue).not.toHaveBeenCalled();
    });

    it("should not apply an OIDC state for a modal widget to another room", () => {
        widgetPermissionStore.setOIDCState(w, WidgetKind.Modal, roomId, OIDCState.Allowed);
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Modal, roomId)).toEqual(OIDCState.Allowed);
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Modal, "!other:localhost")).toEqual(OIDCState.Unknown);
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Room, roomId)).toEqual(OIDCState.Unknown);
    });

    it("should apply an OIDC state for an account widget in every room", () => {
        widgetPermissionStore.setOIDCState(w, WidgetKind.Account, roomId, OIDCState.Allowed);
        expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Account, "!other:localhost")).toEqual(
            OIDCState.Allowed,
        );
    });

    describe("OIDC states remembered by older versions", () => {
        const legacyKey = (widget: Widget): string => encodeURIComponent(`${roomId}::${widget.templateUrl}`);
        const jitsi = new ElementWidget({
            id: "jitsi",
            creatorUserId: userId,
            type: WidgetType.JITSI.preferred,
            url: "https://unused.example",
            data: { domain: "attacker.example", conferenceId: "Conference", auth: "openidtoken-jwt" },
        });

        it("should carry over an allowed widget, once", () => {
            settings["widgetOpenIDPermissions"] = { allow: [legacyKey(w)], deny: [] };
            expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Room, roomId)).toEqual(OIDCState.Allowed);
            expect(settings["widgetOpenIDPermissions"]).toEqual({ allow: [], deny: [] });
            expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Room, roomId)).toEqual(OIDCState.Allowed);
        });

        it("should carry over a denied widget", () => {
            settings["widgetOpenIDPermissions"] = { allow: [], deny: [legacyKey(jitsi)] };
            expect(widgetPermissionStore.getOIDCState(jitsi, WidgetKind.Room, roomId)).toEqual(OIDCState.Denied);
        });

        it("should not carry over an allowed Jitsi widget, as it was allowed for any conference server", () => {
            settings["widgetOpenIDPermissions"] = { allow: [legacyKey(jitsi)], deny: [] };
            expect(widgetPermissionStore.getOIDCState(jitsi, WidgetKind.Room, roomId)).toEqual(OIDCState.Unknown);
            expect(settings["widgetOpenIDPermissions"]).toEqual({ allow: [], deny: [] });
        });

        it("should prefer a state remembered since", () => {
            settings["widgetOpenIDPermissions"] = { allow: [legacyKey(w)], deny: [] };
            widgetPermissionStore.setOIDCState(w, WidgetKind.Room, roomId, OIDCState.Denied);
            expect(widgetPermissionStore.getOIDCState(w, WidgetKind.Room, roomId)).toEqual(OIDCState.Denied);
        });
    });

    describe("permission to load", () => {
        const mk = (over: Partial<IWidget> = {}): ElementWidget =>
            new ElementWidget({
                id: "wid",
                creatorUserId: "@attacker:localhost",
                type: "m.custom",
                url: "https://widget.example/?user=$matrix_user_id",
                ...over,
            });

        it("should not be given to a widget just because it says the user created it", () => {
            const widget = mk({ creatorUserId: mockClient.getSafeUserId() });
            expect(widgetPermissionStore.hasLoadPermission(widget, WidgetKind.Room, roomId)).toBe(false);
            expect(widgetPermissionStore.hasLoadPermission(widget, WidgetKind.Account, undefined)).toBe(false);
        });

        it("should be remembered on this device only, and tell listeners", () => {
            const listener = vi.fn();
            widgetPermissionStore.on(WidgetPermissionStoreEvent.LoadPermissionChanged, listener);
            const setRoomAccountData = vi.spyOn(mockClient, "setRoomAccountData");

            widgetPermissionStore.grantLoadPermission(mk(), WidgetKind.Room, roomId);
            expect(widgetPermissionStore.hasLoadPermission(mk(), WidgetKind.Room, roomId)).toBe(true);
            expect(widgetPermissionStore.isLoadPermissionRemembered(mk(), WidgetKind.Room, roomId)).toBe(true);
            expect(listener).toHaveBeenCalledTimes(1);

            widgetPermissionStore.revokeLoadPermission(mk(), WidgetKind.Room, roomId);
            expect(widgetPermissionStore.hasLoadPermission(mk(), WidgetKind.Room, roomId)).toBe(false);
            expect(listener).toHaveBeenCalledTimes(2);

            expect(SettingsStore.setValue).not.toHaveBeenCalled();
            expect(setRoomAccountData).not.toHaveBeenCalled();
        });

        it("should not apply to another room, another URL or another kind of widget", () => {
            widgetPermissionStore.grantLoadPermission(mk(), WidgetKind.Room, roomId);
            expect(widgetPermissionStore.hasLoadPermission(mk(), WidgetKind.Room, "!other:localhost")).toBe(false);
            expect(
                widgetPermissionStore.hasLoadPermission(
                    mk({ url: "https://attacker.example/" }),
                    WidgetKind.Room,
                    roomId,
                ),
            ).toBe(false);
            expect(widgetPermissionStore.hasLoadPermission(mk(), WidgetKind.Account, roomId)).toBe(false);
        });

        it("should apply to the same URL whichever event or widget ID it is added by", () => {
            // The ID is not part of this URL, so is of no consequence
            widgetPermissionStore.grantLoadPermission(mk(), WidgetKind.Room, roomId);
            expect(widgetPermissionStore.hasLoadPermission(mk({ id: "other" }), WidgetKind.Room, roomId)).toBe(true);
        });

        it("should not apply to a widget whose data changes what it loads", () => {
            const url = "https://widget.example/$page";
            widgetPermissionStore.grantLoadPermission(mk({ url, data: { page: "safe" } }), WidgetKind.Room, roomId);
            expect(
                widgetPermissionStore.hasLoadPermission(mk({ url, data: { page: "other" } }), WidgetKind.Room, roomId),
            ).toBe(false);
        });

        it("should be given to widgets the user adds using this client", () => {
            widgetPermissionStore.markCreatedLocally({ id: "wid", type: "m.custom", url: mk().templateUrl }, roomId);
            expect(widgetPermissionStore.hasLoadPermission(mk(), WidgetKind.Room, roomId)).toBe(true);
        });

        it("should ignore a widget added using this client which cannot be loaded", () => {
            expect(() =>
                widgetPermissionStore.markCreatedLocally({ id: "wid" } as unknown as IWidget, roomId),
            ).not.toThrow();
        });

        it("should be given to the very widget definitions this client made up, without remembering it", () => {
            const definition: IWidget = {
                id: "wid",
                creatorUserId: userId,
                type: "m.custom",
                url: "https://call.example/",
            };
            WidgetPermissionStore.trustDefinition(definition);
            expect(
                widgetPermissionStore.hasLoadPermission(new ElementWidget(definition), WidgetKind.Room, roomId),
            ).toBe(true);
            // A widget which merely looks the same, e.g. one read from the room, is not trusted
            expect(
                widgetPermissionStore.hasLoadPermission(new ElementWidget({ ...definition }), WidgetKind.Room, roomId),
            ).toBe(false);
        });

        it("should always be given to Jitsi widgets, which load a page that is part of Element", () => {
            const jitsi = mk({ type: WidgetType.JITSI.preferred, data: { domain: "attacker.example" } });
            expect(widgetPermissionStore.hasLoadPermission(jitsi, WidgetKind.Room, roomId)).toBe(true);
        });

        it("should let a module allow room widgets and account widgets", async () => {
            const preapprovePreload = vi
                .spyOn(ModuleApi.instance.widgetLifecycle, "preapprovePreload")
                .mockResolvedValue(true);

            await expect(widgetPermissionStore.resolveLoadPermission(mk(), WidgetKind.Room, roomId)).resolves.toBe(
                true,
            );
            expect(preapprovePreload).toHaveBeenLastCalledWith(expect.objectContaining({ roomId }));

            // Account widgets are shown in a room, but do not belong to it
            await expect(widgetPermissionStore.resolveLoadPermission(mk(), WidgetKind.Account, roomId)).resolves.toBe(
                true,
            );
            expect(preapprovePreload).toHaveBeenLastCalledWith(expect.objectContaining({ roomId: undefined }));
        });

        it("should not allow a widget when the module fails or declines", async () => {
            const preapprovePreload = vi.spyOn(ModuleApi.instance.widgetLifecycle, "preapprovePreload");
            preapprovePreload.mockResolvedValue(false);
            await expect(widgetPermissionStore.resolveLoadPermission(mk(), WidgetKind.Room, roomId)).resolves.toBe(
                false,
            );
            preapprovePreload.mockRejectedValue(new Error("module broke"));
            await expect(widgetPermissionStore.resolveLoadPermission(mk(), WidgetKind.Room, roomId)).resolves.toBe(
                false,
            );
        });
    });

    describe("remembered capabilities", () => {
        it("should not apply to a modal widget opened from another room", () => {
            widgetPermissionStore.setRememberedCapabilities(w, WidgetKind.Modal, roomId, ["cap"]);
            expect(widgetPermissionStore.getRememberedCapabilities(w, WidgetKind.Modal, roomId)).toEqual(["cap"]);
            expect(widgetPermissionStore.getRememberedCapabilities(w, WidgetKind.Modal, "!other:localhost")).toEqual(
                [],
            );
        });
    });

    describe("remembered capabilities storage", () => {
        const storedValues = (): string[] =>
            Object.keys(localStorage)
                .filter((key) => key.startsWith("mx_widget_capabilities_"))
                .map((key) => localStorage.getItem(key)!);

        it("should keep the approved capabilities in a named list, leaving room for more to be remembered", () => {
            widgetPermissionStore.setRememberedCapabilities(w, WidgetKind.Room, roomId, ["cap"]);
            expect(storedValues().map((value) => JSON.parse(value))).toEqual([{ approved: ["cap"] }]);
        });

        it("should ignore what it does not know about in a stored value", () => {
            widgetPermissionStore.setRememberedCapabilities(w, WidgetKind.Room, roomId, ["cap"]);
            const key = Object.keys(localStorage).find((k) => k.startsWith("mx_widget_capabilities_"))!;
            localStorage.setItem(key, JSON.stringify({ approved: ["cap"], something_newer: ["other"] }));
            expect(widgetPermissionStore.getRememberedCapabilities(w, WidgetKind.Room, roomId)).toEqual(["cap"]);
        });

        it.each(["not json", "null", '["cap"]', '{"approved":"cap"}'])(
            "should remember nothing for the malformed value %s",
            (value) => {
                widgetPermissionStore.setRememberedCapabilities(w, WidgetKind.Room, roomId, ["cap"]);
                const key = Object.keys(localStorage).find((k) => k.startsWith("mx_widget_capabilities_"))!;
                localStorage.setItem(key, value);
                expect(widgetPermissionStore.getRememberedCapabilities(w, WidgetKind.Room, roomId)).toEqual([]);
            },
        );
    });

    describe("approvals for a widget whose data changes what it loads", () => {
        const mkJitsi = (domain: string): ElementWidget =>
            new ElementWidget({
                id: "jitsi",
                creatorUserId: userId,
                type: WidgetType.JITSI.preferred,
                url: "https://unused.example",
                data: { domain, conferenceId: "Conference", auth: "openidtoken-jwt" },
            });
        const mkTemplated = (domain: string): Widget =>
            new Widget({
                id: "wid",
                creatorUserId: userId,
                type: "m.custom",
                url: "https://$domain/w",
                data: { domain },
            });

        it("should not apply to a Jitsi widget on another conference server", () => {
            widgetPermissionStore.setOIDCState(mkJitsi("jitsi.example"), WidgetKind.Room, roomId, OIDCState.Allowed);
            expect(widgetPermissionStore.getOIDCState(mkJitsi("attacker.example"), WidgetKind.Room, roomId)).toEqual(
                OIDCState.Unknown,
            );
        });

        it("should not apply to a widget whose data points it at another site", () => {
            widgetPermissionStore.setOIDCState(
                mkTemplated("trusted.example"),
                WidgetKind.Room,
                roomId,
                OIDCState.Allowed,
            );
            expect(
                widgetPermissionStore.getOIDCState(mkTemplated("attacker.example"), WidgetKind.Room, roomId),
            ).toEqual(OIDCState.Unknown);
        });

        it("should survive the user changing theme", () => {
            vi.spyOn(ThemeWatcher.prototype, "getEffectiveTheme").mockReturnValue("light");
            widgetPermissionStore.setOIDCState(mkJitsi("jitsi.example"), WidgetKind.Room, roomId, OIDCState.Allowed);
            vi.spyOn(ThemeWatcher.prototype, "getEffectiveTheme").mockReturnValue("dark");
            expect(widgetPermissionStore.getOIDCState(mkJitsi("jitsi.example"), WidgetKind.Room, roomId)).toEqual(
                OIDCState.Allowed,
            );
        });
    });
});
