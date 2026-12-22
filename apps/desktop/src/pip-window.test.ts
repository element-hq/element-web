/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { type BrowserWindow, type WebContents } from "electron";

import { isPipWindowRequest, PIP_WINDOW_NAME, setupPipWindow } from "./pip-window.js";

describe("isPipWindowRequest", () => {
    it("accepts an empty window with the Picture-in-Picture name", () => {
        expect(isPipWindowRequest({ url: "about:blank", frameName: PIP_WINDOW_NAME })).toBe(true);
    });

    it.each([
        { url: "about:blank", frameName: "" },
        { url: "https://example.org/", frameName: PIP_WINDOW_NAME },
        { url: "vector://vector/webapp/", frameName: PIP_WINDOW_NAME },
    ])("rejects $url named '$frameName'", (details) => {
        expect(isPipWindowRequest(details)).toBe(false);
    });
});

describe("setupPipWindow", () => {
    /** A window whose `destroy` emits `closed`, as Electron's does. */
    class FakeWindow extends EventEmitter {
        public destroyed = false;
        public setAlwaysOnTop = vi.fn();
        public setVisibleOnAllWorkspaces = vi.fn();
        public removeMenu = vi.fn();
        public isDestroyed = (): boolean => this.destroyed;
        public destroy = vi.fn((): void => {
            this.destroyed = true;
            this.emit("closed");
        });
    }
    class FakeWebContents extends EventEmitter {
        public destroyed = false;
        public isDestroyed = (): boolean => this.destroyed;
    }

    let pipWindow: FakeWindow;
    let opener: FakeWebContents;

    beforeEach(() => {
        pipWindow = new FakeWindow();
        opener = new FakeWebContents();
        setupPipWindow(pipWindow as unknown as BrowserWindow, opener as unknown as WebContents);
    });

    it("keeps the window above other windows, without a menu", () => {
        expect(pipWindow.setAlwaysOnTop).toHaveBeenCalledWith(true, "floating");
        expect(pipWindow.removeMenu).toHaveBeenCalled();
    });

    it("shows the window on every workspace", () => {
        expect(pipWindow.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true);
    });

    it("closes the window when the opener loads another document", () => {
        opener.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
        expect(pipWindow.destroy).toHaveBeenCalled();
    });

    it.each([
        { isMainFrame: true, isSameDocument: true },
        { isMainFrame: false, isSameDocument: false },
    ])("keeps the window when the opener's document stays ($isMainFrame, $isSameDocument)", (details) => {
        opener.emit("did-start-navigation", details);
        expect(pipWindow.destroy).not.toHaveBeenCalled();
    });

    it.each(["render-process-gone", "destroyed"])("closes the window when the opener emits %s", (event) => {
        opener.emit(event);
        expect(pipWindow.destroy).toHaveBeenCalledTimes(1);
    });

    it("stops following the opener once the window is closed", () => {
        pipWindow.destroy();
        expect(opener.listenerCount("did-start-navigation")).toBe(0);
        expect(opener.listenerCount("render-process-gone")).toBe(0);
        expect(opener.listenerCount("destroyed")).toBe(0);

        opener.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
        expect(pipWindow.destroy).toHaveBeenCalledTimes(1);
    });

    it("leaves a destroyed opener alone when the window closes", () => {
        opener.destroyed = true;
        const off = vi.spyOn(opener, "off");
        pipWindow.emit("closed");
        expect(off).not.toHaveBeenCalled();
    });
});
