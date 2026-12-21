/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { type MatrixClient, type Room, RoomEvent } from "matrix-js-sdk/src/matrix";
import { vi, describe, it, expect, beforeEach, afterEach, type MockedObject } from "vitest";
import { render } from "test-utils-rtl";
import { mkRoom, mockPlatformPeg, stubClient, unmockPlatformPeg } from "test-utils";

import { PipWindowViewModel } from "./PipWindowViewModel";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type ElementCall } from "../../models/Call";

describe("PipWindowViewModel", () => {
    let vm: PipWindowViewModel;
    let room: MockedObject<Room>;
    let content: HTMLElement;

    beforeEach(() => {
        const client = stubClient() as MockedObject<MatrixClient>;
        room = mkRoom(client, "!example");
        content = document.createElement("div");
        const call = { widget: { id: "call-widget" }, roomId: room.roomId } as unknown as ElementCall;
        vm = new PipWindowViewModel({ room, call, content });
    });

    afterEach(() => {
        vm.dispose();
        unmockPlatformPeg();
        vi.restoreAllMocks();
    });

    it("describes the call's room", () => {
        expect(vm.getSnapshot()).toEqual({ widgetId: "call-widget", roomName: room.name, roomId: room.roomId });
    });

    it("updates room name", () => {
        room.name = "New Room Name";
        room.emit(RoomEvent.Name, room);
        expect(vm.getSnapshot().roomName).toBe("New Room Name");
    });

    it("goes back to the room's call view, in Element Web's window", () => {
        const dispatchSpy = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        const focusWindow = vi.fn();
        mockPlatformPeg({ focusWindow });
        const ev = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as React.MouseEvent;

        vm.onBackClick(ev);

        expect(dispatchSpy).toHaveBeenCalledWith({
            action: Action.ViewRoom,
            room_id: room.roomId,
            view_call: true,
            metricsTrigger: "WebFloatingCallWindow",
        });
        expect(focusWindow).toHaveBeenCalled();
    });

    it("moves the element holding the call into its place in the view", () => {
        const { container, rerender } = render(<vm.persistentAppComponent />);
        expect(content.parentElement).toBe(container.firstElementChild);

        // Rendering again leaves it where it is
        const appendChild = vi.spyOn(container.firstElementChild!, "appendChild");
        rerender(<vm.persistentAppComponent />);
        expect(appendChild).not.toHaveBeenCalled();
    });

    it("leaves moving the window to the platform", () => {
        expect(() => vm.onStartMoving()).not.toThrow();
    });
});
