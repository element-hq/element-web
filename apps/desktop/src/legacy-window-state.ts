/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// One-off migration from the `electron-window-state` library to Electron's built-in `windowStatePersistence`.
// TODO: remove this module (and its use in electron-main.ts) after some time, by which point users will have
// launched a release containing it and had their state migrated.

import fs from "node:fs";
import path from "node:path";
import { app, screen, type BrowserWindow, type Rectangle } from "electron";

/**
 * Window state saved by the `electron-window-state` library.
 */
export interface LegacyWindowState {
    /** The window's normal bounds. Empty if they were invalid; x and y are left out if no display shows them now. */
    bounds: Partial<Rectangle>;
    /** Whether the window was maximised. */
    isMaximized: boolean;
    /** Whether the window was fullscreen. */
    isFullScreen: boolean;
}

function isInteger(value: unknown): value is number {
    return Number.isInteger(value);
}

function isOnSomeDisplay(bounds: Rectangle): boolean {
    return screen
        .getAllDisplays()
        .some(
            ({ workArea }) =>
                bounds.x < workArea.x + workArea.width &&
                bounds.x + bounds.width > workArea.x &&
                bounds.y < workArea.y + workArea.height &&
                bounds.y + bounds.height > workArea.y,
        );
}

function parseBounds(saved: Record<string, unknown>): Partial<Rectangle> {
    const { x, y, width, height } = saved;
    if (!isInteger(width) || width <= 0 || !isInteger(height) || height <= 0) return {};
    if (!isInteger(x) || !isInteger(y)) return { width, height };
    // Let the window be centred rather than opened somewhere the user cannot see it
    if (!isOnSomeDisplay({ x, y, width, height })) return { width, height };
    return { x, y, width, height };
}

/**
 * Read the window state left behind by `electron-window-state`, then delete it so it is only used once.
 * Electron's own persisted state takes over from the first window created after this.
 *
 * Must be called after the app is ready, as it uses the `screen` module.
 *
 * @returns the legacy state, or undefined if there was none or it could not be read
 */
export function takeLegacyWindowState(): LegacyWindowState | undefined {
    const file = path.join(app.getPath("userData"), "window-state.json");

    let saved: unknown;
    try {
        saved = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
        // Missing or corrupt: either way there is nothing to migrate
    } finally {
        try {
            fs.rmSync(file, { force: true });
        } catch (e) {
            console.warn("Failed to remove legacy window state", e);
        }
    }

    if (!saved || typeof saved !== "object") return undefined;
    const state = saved as Record<string, unknown>;
    return {
        bounds: parseBounds(state),
        isMaximized: state.isMaximized === true,
        isFullScreen: state.isFullScreen === true,
    };
}

/**
 * Maximise or fullscreen the window the first time it is shown, if the legacy state says it was.
 * Waiting for the first show keeps a window that starts hidden in the tray from being shown early.
 *
 * @param window - the main window
 * @param state - the legacy state from {@link takeLegacyWindowState}
 */
export function applyLegacyDisplayMode(window: BrowserWindow, state: LegacyWindowState): void {
    if (!state.isFullScreen && !state.isMaximized) return;
    window.once("show", () => {
        if (state.isFullScreen) {
            window.setFullScreen(true);
        } else {
            window.maximize();
        }
    });
}
