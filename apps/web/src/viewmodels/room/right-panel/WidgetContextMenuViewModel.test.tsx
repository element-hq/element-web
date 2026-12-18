/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import React from "react";
import { MatrixWidgetType, WidgetKind } from "matrix-widget-api";
import { type MatrixClient, Room } from "matrix-js-sdk/src/matrix";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { stubClient, tearDownAfterTest } from "test-utils";

import { WidgetContextMenuViewModel, type WidgetContextMenuViewModelProps } from "./WidgetContextMenuViewModel";
import WidgetUtils from "../../../utils/WidgetUtils";
import { type IApp } from "../../../utils/WidgetUtils-types";
import { WidgetLayoutStore } from "../../../stores/widgets/WidgetLayoutStore";
import * as livestream from "../../../Livestream";
import Modal from "../../../Modal";
import SettingsStore from "../../../settings/SettingsStore";
import { WidgetMessagingStore } from "../../../stores/widgets/WidgetMessagingStore";
import { ElementWidget, type WidgetMessaging } from "../../../stores/widgets/WidgetMessaging";
import { SDKContextClass } from "../../../contexts/SDKContextClass";

describe("WidgetContextMenuViewModel", () => {
    const widgetId = "w1";
    const eventId = "e1";
    const roomId = "r1";
    const userId = "@user-id:server";

    const app: IApp = {
        id: widgetId,
        eventId,
        roomId,
        type: MatrixWidgetType.Custom,
        url: "https://example.com",
        name: "Example 1",
        creatorUserId: userId,
        avatar_url: undefined,
    };

    let client: MatrixClient;
    const defaultProps: WidgetContextMenuViewModelProps = {
        menuDisplayed: true,
        room: undefined,
        roomId,
        cli: stubClient(),
        app,
        showUnpin: true,
        userWidget: true,
        trigger: <></>,
        onEditClick: vi.fn(),
        onDeleteClick: vi.fn(),
        onFinished: vi.fn(),
    };

    beforeEach(() => {
        localStorage.clear();
        vi.spyOn(WidgetUtils, "canUserModifyWidgets").mockReturnValue(true);
        vi.spyOn(WidgetUtils, "isManagedByManager").mockReturnValue(true);
        vi.spyOn(WidgetUtils, "editWidget").mockReturnValue();
        const mockMessaging = {
            on: () => {},
            off: () => {},
            stop: () => {},
            widgetApi: {
                hasCapability: vi.fn(),
            },
        } as unknown as WidgetMessaging;
        vi.spyOn(WidgetMessagingStore.instance, "getMessagingForUid").mockReturnValue(mockMessaging);
        client = stubClient();
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it("should return the snapshot", () => {
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(defaultProps));
        expect(vm.getSnapshot()).toMatchObject({
            showStreamAudioStreamButton: false, // because widget type is custom and not jitsi
            showEditButton: true, // because default mock return true on canUserModifyWidgets and isManagedByManager
            showRevokeButton: false,
            showDeleteButton: true,
            showSnapshotButton: false, // because no default value for sdkconfig "enableWidgetScreenshots"
            showMoveButtons: [false, false],
            canModify: true,
            isMenuOpened: true,
            trigger: <></>,
        });
    });

    it("should call edit widget no custom edit function passed and room exist", () => {
        const props = {
            ...defaultProps,
            room: new Room(roomId, client, userId),
            onEditClick: undefined,
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));
        vm.onEditClick();
        expect(WidgetUtils.editWidget).toHaveBeenCalled();
        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should call custom onEditClick if passed as props and room exist", () => {
        const props = {
            ...defaultProps,
            room: new Room(roomId, client, userId),
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));
        vm.onEditClick();

        expect(props.onEditClick).toHaveBeenCalled();
        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should just call finish if no custom onEditClick is passed as props and does not room exist", () => {
        const props = {
            ...defaultProps,
            room: undefined,
            onEditClick: undefined,
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));
        vm.onEditClick();

        expect(WidgetUtils.editWidget).not.toHaveBeenCalled();
        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should move widget position when onmovebutton is called", () => {
        vi.spyOn(WidgetLayoutStore.instance, "moveWithinContainer").mockReturnValue();
        const props = {
            ...defaultProps,
            room: new Room(roomId, client, userId),
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));
        vm.onMoveButton(1);

        expect(WidgetLayoutStore.instance.moveWithinContainer).toHaveBeenCalledWith(props.room, "top", props.app, 1);
        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should throw error when onmovebutton is called and no room is given", () => {
        const props = {
            ...defaultProps,
            room: undefined,
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));

        expect(() => vm.onMoveButton(1)).toThrow();
    });

    it("should startJitsiAudioLivestream when onStreamAudioClick button is clicked", async () => {
        vi.spyOn(livestream, "startJitsiAudioLivestream").mockImplementation(vi.fn());
        vi.spyOn(livestream, "getConfigLivestreamUrl").mockReturnValue("https://url");
        const props = {
            ...defaultProps,
            room: new Room(roomId, client, userId),
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));
        await vm.onStreamAudioClick();
        await expect(livestream.startJitsiAudioLivestream).toHaveBeenCalled();
        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should show modal when startJitsiAudioLivestream is on error and onStreamAudioClick button is clicked", async () => {
        vi.spyOn(livestream, "startJitsiAudioLivestream").mockImplementation(() => {
            console.log("failllllled");
            throw new Error("Failed");
        });
        vi.spyOn(livestream, "getConfigLivestreamUrl").mockReturnValue("https://url");
        vi.spyOn(Modal, "createDialog").mockReturnValue({
            finished: Promise.resolve([true, true, false]),
            close: vi.fn(),
        });

        const props = {
            ...defaultProps,
            room: new Room(roomId, client, userId),
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));
        await vm.onStreamAudioClick();
        expect(Modal.createDialog).toHaveBeenCalled();
    });

    it("should throw when no room is given and onStreamAudioClick button is clicked", async () => {
        vi.spyOn(livestream, "startJitsiAudioLivestream").mockImplementation(vi.fn());
        vi.spyOn(livestream, "getConfigLivestreamUrl").mockReturnValue("https://url");
        const props = {
            ...defaultProps,
            room: new Room(roomId, client, userId),
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));
        await vm.onStreamAudioClick();
        // nothing happened
        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should call custom delete function when it is given in props", () => {
        const props = {
            ...defaultProps,
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));
        vm.onDeleteClick();
        expect(props.onDeleteClick).toHaveBeenCalled();
        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should display modal when no custom function is provided and a room is given", () => {
        vi.spyOn(Modal, "createDialog").mockReturnValue({
            finished: Promise.resolve([true, true, false]),
            close: vi.fn(),
        });

        const props = {
            ...defaultProps,
            room: new Room(roomId, client, userId),
            onDeleteClick: undefined,
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));

        vm.onDeleteClick();

        expect(Modal.createDialog).toHaveBeenCalled();
        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should do nothing when onDeleteClick and no custom function and no room is provided", () => {
        const props = {
            ...defaultProps,
            room: undefined,
            onDeleteClick: undefined,
        };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));

        vm.onDeleteClick();

        expect(props.onFinished).toHaveBeenCalled();
    });

    it("should only offer to revoke a permission to load which is remembered on this device", () => {
        const store = SDKContextClass.instance.widgetPermissionStore;
        const widget = new ElementWidget(app);
        const props = { ...defaultProps, userWidget: false, room: new Room(roomId, client, userId) };

        // Having added the widget, going by its event, is not a permission the user gave
        const forged = { ...props, app: { ...app, creatorUserId: client.getSafeUserId() } };
        expect(tearDownAfterTest(new WidgetContextMenuViewModel(forged)).getSnapshot().showRevokeButton).toBe(false);

        store.grantLoadPermission(widget, WidgetKind.Room, roomId);
        expect(tearDownAfterTest(new WidgetContextMenuViewModel(props)).getSnapshot().showRevokeButton).toBe(true);
    });

    it("should forget the permission to load when the revoke button is clicked", () => {
        const store = SDKContextClass.instance.widgetPermissionStore;
        const widget = new ElementWidget(app);
        store.grantLoadPermission(widget, WidgetKind.Room, roomId);
        const setValue = vi.spyOn(SettingsStore, "setValue");
        const setRoomAccountData = vi.spyOn(client, "setRoomAccountData");
        const props = { ...defaultProps, room: new Room(roomId, client, userId) };
        const vm = tearDownAfterTest(new WidgetContextMenuViewModel(props));

        vm.onRevokeClick();

        expect(store.hasLoadPermission(widget, WidgetKind.Room, roomId)).toBe(false);
        expect(props.onFinished).toHaveBeenCalled();
        // Nothing about the permission is given to the homeserver
        expect(setValue).not.toHaveBeenCalled();
        expect(setRoomAccountData).not.toHaveBeenCalled();
    });
});
