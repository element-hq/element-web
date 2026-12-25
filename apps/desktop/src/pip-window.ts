/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    type BrowserWindow,
    type BrowserWindowConstructorOptions,
    type Event,
    type HandlerDetails,
    type WebContents,
    type WebContentsDidStartNavigationEventParams,
} from "electron";

/**
 * The name Element Web gives the Picture-in-Picture window it opens for a call with `window.open`.
 * Must match `PIP_WINDOW_NAME` in Element Web's `ElectronPlatform`.
 */
export const PIP_WINDOW_NAME = "element-call-pip";

/**
 * Whether a `window.open` call asks for the Picture-in-Picture window: an empty window with our name.
 * Element Web fills it by moving the call's DOM into it, so it never needs to load a URL.
 */
export function isPipWindowRequest(details: Pick<HandlerDetails, "url" | "frameName">): boolean {
    return details.url === "about:blank" && details.frameName === PIP_WINDOW_NAME;
}

/**
 * The window options for the Picture-in-Picture window, on top of the size Element Web asks for.
 *
 * No `webPreferences`: the window has to keep its opener's, so that it stays in the opener's renderer
 * process, which is what lets Element Web reach into its document.
 */
export const PIP_WINDOW_OPTIONS: BrowserWindowConstructorOptions = {
    alwaysOnTop: true,
    // Element Web renders the window's header itself, to look like its in-app Picture-in-Picture: the
    // header is what the window is dragged by, and its back button is the way out of the window.
    frame: false,
    minWidth: 240,
    minHeight: 135,
    // It is a view of the call in the main window rather than a window of its own to switch to
    skipTaskbar: true,
    // Without a taskbar entry a minimised window could not be brought back
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
};

/**
 * Sets up a Picture-in-Picture window that Element Web just opened.
 *
 * The window shows DOM that lives in the opener's document, so it is closed whenever that document goes
 * away: Electron does not close it by itself when the opener reloads.
 *
 * @param pipWindow - the new window
 * @param opener - the web contents that opened it
 */
export function setupPipWindow(
    // The parts of the window used here, rather than the class: Electron hands the window over as a
    // value that oxlint does not accept where an instance of the `BrowserWindow` class is asked for.
    pipWindow: Pick<
        BrowserWindow,
        "setVisibleOnAllWorkspaces" | "setAlwaysOnTop" | "removeMenu" | "isDestroyed" | "destroy" | "once"
    >,
    opener: WebContents,
): void {
    // Above ordinary always-on-top windows too, where the platform has such levels
    pipWindow.setAlwaysOnTop(true, "floating");
    // Follow the user around while they switch workspaces/Desktops.
    pipWindow.setVisibleOnAllWorkspaces(true);
    // The application menu belongs to the main window (no-op on macOS, where there is one menu bar)
    pipWindow.removeMenu();

    const close = (): void => {
        if (!pipWindow.isDestroyed()) pipWindow.destroy();
    };
    const onNavigation = (details: Event<WebContentsDidStartNavigationEventParams>): void => {
        // Element Web's own navigation changes the URL fragment only, which keeps the document
        if (details.isMainFrame && !details.isSameDocument) close();
    };
    opener.on("did-start-navigation", onNavigation);
    opener.on("render-process-gone", close);
    opener.on("destroyed", close);
    pipWindow.once("closed", () => {
        if (opener.isDestroyed()) return;
        opener.off("did-start-navigation", onNavigation);
        opener.off("render-process-gone", close);
        opener.off("destroyed", close);
    });
}
