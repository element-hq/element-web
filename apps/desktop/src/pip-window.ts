/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { randomUUID } from "node:crypto";
import {
    type BrowserWindow,
    type BrowserWindowConstructorOptions,
    type Event,
    type HandlerDetails,
    type WebContents,
    type WebContentsDidStartNavigationEventParams,
} from "electron";

/** What the name of every Picture-in-Picture window starts with. A one-time secret follows it. */
const PIP_WINDOW_NAME_PREFIX = "element-call-pip-";

/** The name of the one Picture-in-Picture window that may be opened next, if Element Web asked for one. */
let pipWindowName: string | null = null;

/**
 * Makes the name under which the next Picture-in-Picture window may be opened with `window.open`.
 *
 * A widget in a room can call `window.open` as well, and the request does not show which frame made
 * it. So the name holds a secret that only Element Web gets, over IPC, which a widget cannot reach.
 * Asking again replaces the name, and with it a request that was never made.
 */
export function createPipWindowName(): string {
    pipWindowName = PIP_WINDOW_NAME_PREFIX + randomUUID();
    return pipWindowName;
}

/**
 * Whether a `window.open` call asks for the Picture-in-Picture window that Element Web was given the
 * name for: an empty window with that name. Element Web fills it by moving the call's DOM into it, so
 * it never needs to load a URL.
 *
 * The name is good for one window, so a matching request uses it up. Other requests leave it alone,
 * so that a widget cannot take Element Web's window away by asking for windows of its own.
 */
export function takePipWindowRequest(details: Pick<HandlerDetails, "url" | "frameName">): boolean {
    if (pipWindowName === null || details.url !== "about:blank" || details.frameName !== pipWindowName) return false;
    pipWindowName = null;
    return true;
}

/**
 * Whether a new window was opened by the top-level frame of `opener`, which is Element Web itself,
 * rather than by a frame inside it such as a widget.
 */
export function isOpenedByMainFrame(newContents: Pick<WebContents, "opener">, opener: WebContents): boolean {
    return newContents.opener !== null && newContents.opener === opener.mainFrame;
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
