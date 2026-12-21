/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TypedEventEmitter } from "matrix-js-sdk/src/matrix";
import { mockPlatformPeg, unmockPlatformPeg } from "test-utils";

import { DocumentPipStore, DocumentPipStoreEvent } from "./DocumentPipStore";
import PersistedElement, { getPersistKey } from "../components/views/elements/PersistedElement";
import { CallEvent, ConnectionState, type ElementCall } from "../models/Call";
import WidgetUtils from "../utils/WidgetUtils";
import { type SDKContextClass } from "../contexts/SDKContextClass";
import { type RoomViewStore } from "./RoomViewStore";
import { UPDATE_EVENT } from "./AsyncStore";
import defaultDispatcher from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";

describe("DocumentPipStore", () => {
    const roomId = "!room:example.org";
    let call: ElementCall;
    let persistKey: string;
    let pipWindow: Window & { emitPageHide: () => void };
    let requestWindow: ReturnType<typeof vi.fn>;
    let roomViewStore: RoomViewStore & { isViewingCall: ReturnType<typeof vi.fn>; getRoomId: ReturnType<typeof vi.fn> };
    let store: DocumentPipStore;

    beforeEach(() => {
        roomViewStore = Object.assign(new TypedEventEmitter(), {
            isViewingCall: vi.fn().mockReturnValue(false),
            getRoomId: vi.fn().mockReturnValue(roomId),
        }) as unknown as typeof roomViewStore;
        store = new DocumentPipStore({ roomViewStore } as unknown as SDKContextClass);

        call = Object.assign(new TypedEventEmitter(), {
            widget: { id: "call-widget", roomId, type: "m.call" },
            roomId,
            connected: true,
        }) as unknown as ElementCall;
        persistKey = getPersistKey(WidgetUtils.getWidgetUid(call.widget));

        const listeners = new Map<string, () => void>();
        pipWindow = {
            document: document.implementation.createHTMLDocument("pip"),
            addEventListener: vi.fn((name: string, fn: () => void) => listeners.set(name, fn)),
            removeEventListener: vi.fn((name: string) => listeners.delete(name)),
            close: vi.fn(() => listeners.get("pagehide")?.()),
            focus: vi.fn(),
            emitPageHide: () => listeners.get("pagehide")?.(),
        } as unknown as typeof pipWindow;
        requestWindow = vi.fn().mockResolvedValue(pipWindow);
        mockPlatformPeg({ supportsPipWindow: () => true, requestPipWindow: requestWindow });

        vi.spyOn(PersistedElement, "isMounted").mockReturnValue(true);
        vi.spyOn(PersistedElement, "detach").mockReturnValue(true);
        vi.spyOn(PersistedElement, "reattach").mockReturnValue(true);
    });

    afterEach(() => {
        store.close();
        vi.restoreAllMocks();
        unmockPlatformPeg();
    });

    it("does nothing on a platform that cannot open the window", async () => {
        mockPlatformPeg({ supportsPipWindow: () => false, requestPipWindow: requestWindow });

        await store.open(call);

        expect(requestWindow).not.toHaveBeenCalled();
        expect(store.call).toBeNull();
    });

    it("moves the call into a frame of its own in a window without a title bar", async () => {
        mockPlatformPeg({
            supportsPipWindow: () => true,
            requestPipWindow: requestWindow,
            pipWindowIsFrameless: () => true,
        });

        await store.open(call);

        const frame = store.frame!;
        expect(frame.call).toBe(call);
        expect(frame.root.parentElement).toBe(pipWindow.document.body);
        expect(frame.content.parentElement).toBe(frame.root);
        expect(PersistedElement.detach).toHaveBeenCalledWith(persistKey, frame.content);
        // The same object until the window closes, so that what renders the header does not start over
        expect(store.frame).toBe(frame);

        store.close();
        expect(store.frame).toBeNull();
    });

    it("has no frame in a window with a title bar", async () => {
        await store.open(call);
        expect(store.frame).toBeNull();
    });

    it("moves the call's persisted tree into a new window", async () => {
        const style = document.createElement("style");
        style.textContent = ".mx_Test { color: red }";
        document.head.appendChild(style);
        document.body.className = "cpd-theme-light";
        const onUpdate = vi.fn();
        store.on(DocumentPipStoreEvent.Update, onUpdate);

        await store.open(call);

        expect(requestWindow).toHaveBeenCalledWith({ width: 640, height: 360 });
        expect(PersistedElement.detach).toHaveBeenCalledWith(persistKey, pipWindow.document.body);
        expect(store.call).toBe(call);
        expect(store.pipWindow).toBe(pipWindow);
        expect(store.isShowing(call)).toBe(true);
        expect(store.isShowingWidget("call-widget", roomId)).toBe(true);
        expect(store.isShowingWidget("other", roomId)).toBe(false);
        expect(onUpdate).toHaveBeenCalledTimes(1);
        // The window got the page's stylesheets and theme
        const copiedStyles = Array.from(pipWindow.document.head.querySelectorAll("style"), (s) => s.textContent);
        expect(copiedStyles).toContain(".mx_Test { color: red }");
        expect(pipWindow.document.body.className).toBe("cpd-theme-light");

        style.remove();
        document.body.className = "";
    });

    it("does nothing when the call has nothing rendered", async () => {
        vi.mocked(PersistedElement.isMounted).mockReturnValue(false);
        await store.open(call);
        expect(requestWindow).not.toHaveBeenCalled();
        expect(store.call).toBeNull();
    });

    it("shows the timeline in place of the call view", async () => {
        roomViewStore.isViewingCall.mockReturnValue(true);
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});

        await store.open(call);

        expect(dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: roomId, view_call: false }),
        );
    });

    it("brings the call back when the window is closed by the user", async () => {
        await store.open(call);
        const onUpdate = vi.fn();
        store.on(DocumentPipStoreEvent.Update, onUpdate);

        pipWindow.emitPageHide();

        expect(PersistedElement.reattach).toHaveBeenCalledWith(persistKey);
        expect(store.call).toBeNull();
        expect(onUpdate).toHaveBeenCalledTimes(1);
    });

    it("returns a call that filled the room view to it when the window is closed", async () => {
        roomViewStore.isViewingCall.mockReturnValue(true);
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        await store.open(call);
        // The timeline is showing now
        roomViewStore.isViewingCall.mockReturnValue(false);
        dispatch.mockClear();

        pipWindow.emitPageHide();

        expect(dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: roomId, view_call: true }),
        );
    });

    it("leaves a call that was floating in Element Web's PiP there when the window is closed", async () => {
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        await store.open(call);

        pipWindow.emitPageHide();

        expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ view_call: true }));
    });

    it("does not reopen the call view when the user has moved to another room", async () => {
        roomViewStore.isViewingCall.mockReturnValue(true);
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        await store.open(call);
        roomViewStore.isViewingCall.mockReturnValue(false);
        roomViewStore.getRoomId.mockReturnValue("!other:example.org");
        dispatch.mockClear();

        pipWindow.emitPageHide();

        expect(dispatch).not.toHaveBeenCalled();
    });

    it("does not reopen the call view for a call that has ended", async () => {
        roomViewStore.isViewingCall.mockReturnValue(true);
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        await store.open(call);
        roomViewStore.isViewingCall.mockReturnValue(false);
        dispatch.mockClear();

        (call as unknown as { connected: boolean }).connected = false;
        call.emit(CallEvent.ConnectionState, ConnectionState.Disconnected, ConnectionState.Connected);

        expect(pipWindow.close).toHaveBeenCalled();
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("closes the window when asked to, once", async () => {
        await store.open(call);
        store.close();
        store.close();

        expect(pipWindow.close).toHaveBeenCalledTimes(1);
        expect(PersistedElement.reattach).toHaveBeenCalledTimes(1);
        expect(store.call).toBeNull();
        expect(store.pipWindow).toBeNull();
    });

    it("closes the window when the call disconnects", async () => {
        await store.open(call);
        call.emit(CallEvent.ConnectionState, ConnectionState.Disconnected, ConnectionState.Connected);

        expect(pipWindow.close).toHaveBeenCalled();
        expect(store.call).toBeNull();
    });

    it("closes the window when the call view is opened again", async () => {
        await store.open(call);

        // Some other room's view changing is not our business
        roomViewStore.getRoomId.mockReturnValue("!other:example.org");
        roomViewStore.isViewingCall.mockReturnValue(true);
        roomViewStore.emit(UPDATE_EVENT);
        expect(store.call).toBe(call);

        roomViewStore.getRoomId.mockReturnValue(roomId);
        roomViewStore.emit(UPDATE_EVENT);
        expect(pipWindow.close).toHaveBeenCalled();
        expect(store.call).toBeNull();
    });

    it("focuses the window when the same call is opened twice", async () => {
        await store.open(call);
        await store.open(call);

        expect(requestWindow).toHaveBeenCalledTimes(1);
        expect(pipWindow.focus).toHaveBeenCalled();
    });

    describe("while the platform is still opening a window", () => {
        /** A window whose arrival the test controls, so that requests can overlap. */
        const pendingWindow = (): { window: Window; resolve: () => void } => {
            const pending = {
                document: document.implementation.createHTMLDocument("pip"),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                close: vi.fn(),
                focus: vi.fn(),
            } as unknown as Window;
            let resolve!: () => void;
            requestWindow.mockReturnValueOnce(new Promise<Window>((r) => (resolve = () => r(pending))));
            return { window: pending, resolve };
        };

        it("installs only the most recent request", async () => {
            const onUpdate = vi.fn();
            store.on(DocumentPipStoreEvent.Update, onUpdate);
            const onRoomView = vi.spyOn(roomViewStore, "on");
            const first = pendingWindow();
            const second = pendingWindow();

            const opening = store.open(call);
            const reopening = store.open(call);
            // The browser hands out the windows in either order; the earlier request must not win either way
            second.resolve();
            await reopening;
            first.resolve();
            await opening;

            expect(store.pipWindow).toBe(second.window);
            expect(first.window.close).toHaveBeenCalled();
            expect(first.window.addEventListener).not.toHaveBeenCalled();
            expect(PersistedElement.detach).toHaveBeenCalledTimes(1);
            expect(onRoomView).toHaveBeenCalledTimes(1);
            expect(onUpdate).toHaveBeenCalledTimes(1);
        });

        it("abandons the window when closed in the meantime", async () => {
            const pending = pendingWindow();

            const opening = store.open(call);
            store.close();
            pending.resolve();
            await opening;

            expect(store.call).toBeNull();
            expect(pending.window.close).toHaveBeenCalled();
            expect(PersistedElement.detach).not.toHaveBeenCalled();
        });
    });
});
