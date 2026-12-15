/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { fs as memfs, vol } from "memfs";
import type { BrowserWindow } from "electron";

import { applyLegacyDisplayMode, takeLegacyWindowState, type LegacyWindowState } from "./legacy-window-state.js";

vi.mock("node:fs", () => ({ default: memfs }));

vi.mock("electron", () => ({
    app: {
        getPath: vi.fn().mockReturnValue("/userData"),
    },
    screen: {
        // A 1920x1080 primary display with a 2560x1440 display to its right
        getAllDisplays: vi
            .fn()
            .mockReturnValue([
                { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
                { workArea: { x: 1920, y: 0, width: 2560, height: 1400 } },
            ]),
    },
}));

const FILE = "/userData/window-state.json";

function writeLegacyState(state: unknown): void {
    vol.fromJSON({ [FILE]: typeof state === "string" ? state : JSON.stringify(state) });
}

describe("takeLegacyWindowState", () => {
    beforeEach(() => {
        vol.reset();
    });

    it("returns undefined when there is no legacy state", () => {
        expect(takeLegacyWindowState()).toBeUndefined();
    });

    it("returns the saved state and deletes the file", () => {
        writeLegacyState({ x: 2000, y: 50, width: 1200, height: 900, isMaximized: true, isFullScreen: false });

        expect(takeLegacyWindowState()).toEqual({
            bounds: { x: 2000, y: 50, width: 1200, height: 900 },
            isMaximized: true,
            isFullScreen: false,
        });
        expect(vol.existsSync(FILE)).toBe(false);
    });

    it("keeps the position of a window only partly on a display", () => {
        // Snapped windows on Windows overhang the display edge by their invisible borders
        writeLegacyState({ x: -7, y: 0, width: 974, height: 1047 });

        expect(takeLegacyWindowState()?.bounds).toEqual({ x: -7, y: 0, width: 974, height: 1047 });
    });

    it("drops the position of a window on no display, keeping the size and display mode", () => {
        writeLegacyState({ x: 5000, y: 50, width: 1200, height: 900, isMaximized: true });

        expect(takeLegacyWindowState()).toEqual({
            bounds: { width: 1200, height: 900 },
            isMaximized: true,
            isFullScreen: false,
        });
    });

    it("drops the position when it is incomplete", () => {
        writeLegacyState({ width: 1200, height: 900, isFullScreen: true });

        expect(takeLegacyWindowState()).toEqual({
            bounds: { width: 1200, height: 900 },
            isMaximized: false,
            isFullScreen: true,
        });
    });

    it.each([
        ["a zero width", { x: 0, y: 0, width: 0, height: 900 }, {}],
        ["a fractional height", { x: 0, y: 0, width: 1200, height: 900.5 }, {}],
        ["a string position", { x: "0", y: 0, width: 1200, height: 900 }, { width: 1200, height: 900 }],
    ])("ignores invalid bounds: %s", (_, saved, expected) => {
        writeLegacyState(saved);

        expect(takeLegacyWindowState()?.bounds).toEqual(expected);
    });

    it.each([
        ["corrupt JSON", "{not json"],
        ["JSON that is not an object", "null"],
    ])("returns undefined and deletes the file for %s", (_, contents) => {
        writeLegacyState(contents);

        expect(takeLegacyWindowState()).toBeUndefined();
        expect(vol.existsSync(FILE)).toBe(false);
    });
});

describe("applyLegacyDisplayMode", () => {
    function mockWindow(): BrowserWindow {
        return {
            once: vi.fn(),
            maximize: vi.fn(),
            setFullScreen: vi.fn(),
        } as unknown as BrowserWindow;
    }

    function show(window: BrowserWindow): void {
        const once = window.once as unknown as Mock<(event: string, listener: () => void) => void>;
        expect(once).toHaveBeenCalledWith("show", expect.any(Function));
        once.mock.calls[0][1]();
    }

    function state(overrides: Partial<LegacyWindowState>): LegacyWindowState {
        return { bounds: {}, isMaximized: false, isFullScreen: false, ...overrides };
    }

    it("does nothing for a normal window", () => {
        const window = mockWindow();

        applyLegacyDisplayMode(window, state({}));

        expect(window.once).not.toHaveBeenCalled();
    });

    it("maximises the window when it is first shown, not before", () => {
        const window = mockWindow();

        applyLegacyDisplayMode(window, state({ isMaximized: true }));
        expect(window.maximize).not.toHaveBeenCalled();

        show(window);
        expect(window.maximize).toHaveBeenCalled();
        expect(window.setFullScreen).not.toHaveBeenCalled();
    });

    it("prefers fullscreen over maximised", () => {
        const window = mockWindow();

        applyLegacyDisplayMode(window, state({ isMaximized: true, isFullScreen: true }));
        show(window);

        expect(window.setFullScreen).toHaveBeenCalledWith(true);
        expect(window.maximize).not.toHaveBeenCalled();
    });
});
