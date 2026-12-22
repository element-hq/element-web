/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { type BrowserWindow, type WebContents } from "electron";

import { createPipWindowName, isOpenedByMainFrame, setupPipWindow, takePipWindowRequest } from "./pip-window.js";

describe("takePipWindowRequest", () => {
    it("accepts an empty window with the name made for it, once", () => {
        const frameName = createPipWindowName();
        expect(takePipWindowRequest({ url: "about:blank", frameName })).toBe(true);
        expect(takePipWindowRequest({ url: "about:blank", frameName })).toBe(false);
    });

    it("makes a new name for every window", () => {
        expect(createPipWindowName()).not.toBe(createPipWindowName());
    });

    it("accepts the newest name only", () => {
        const replaced = createPipWindowName();
        const frameName = createPipWindowName();
        expect(takePipWindowRequest({ url: "about:blank", frameName: replaced })).toBe(false);
        expect(takePipWindowRequest({ url: "about:blank", frameName })).toBe(true);
    });

    it("rejects a window that loads a URL", () => {
        const frameName = createPipWindowName();
        expect(takePipWindowRequest({ url: "https://example.org/", frameName })).toBe(false);
        expect(takePipWindowRequest({ url: "vector://vector/webapp/", frameName })).toBe(false);
    });

    it.each(["", "element-call-pip", "element-call-pip-"])(
        "rejects the name '%s' and keeps the right one usable",
        (guess) => {
            const frameName = createPipWindowName();
            expect(takePipWindowRequest({ url: "about:blank", frameName: guess })).toBe(false);
            expect(takePipWindowRequest({ url: "about:blank", frameName })).toBe(true);
        },
    );
});

describe("isOpenedByMainFrame", () => {
    const mainFrame = { name: "main" };
    const opener = { mainFrame } as unknown as WebContents;

    it("accepts a window opened by the opener's top-level frame", () => {
        expect(isOpenedByMainFrame({ opener: mainFrame } as unknown as WebContents, opener)).toBe(true);
    });

    it.each([{ name: "widget" }, null])("rejects a window opened by %o", (frame) => {
        expect(isOpenedByMainFrame({ opener: frame } as unknown as WebContents, opener)).toBe(false);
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
