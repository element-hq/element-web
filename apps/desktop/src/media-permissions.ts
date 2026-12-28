/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { randomUUID } from "node:crypto";
import {
    type BrowserWindow,
    type IpcMainEvent,
    type MediaAccessPermissionRequest,
    type PermissionCheckHandlerHandlerDetails,
    type PermissionRequest,
    type WebContents,
    type WebFrameMain,
    ipcMain,
} from "electron";

import Store from "./store.js";
import { getConfig } from "./config.js";

/** The origin Element itself is served from, see the `vector` scheme registered in electron-main.ts */
const APP_ORIGIN = "vector://vector";
/** Path of the Jitsi wrapper page shipped with Element, which embeds the Jitsi server in its own iframe */
const JITSI_WRAPPER_PATH = "/webapp/jitsi.html";
/** Matches the default in apps/web/src/widgets/Jitsi.ts */
const DEFAULT_JITSI_DOMAIN = "meet.element.io";

/** Sent to the renderer to ask the user whether a widget may use the camera or microphone */
const PROMPT_CHANNEL = "widgetPermissionRequest";
/** Sent by the renderer with the user's answer to a {@link PROMPT_CHANNEL} prompt */
const RESPONSE_CHANNEL = "widgetPermissionResponse";

/** A device a widget can ask to use */
type WidgetMediaPermission = "camera" | "microphone";

const MEDIA_PERMISSIONS: readonly WidgetMediaPermission[] = ["camera", "microphone"];

/** Saved answers for one origin: true means always allow, false never allow, and a missing entry means ask */
export type WidgetMediaDecisions = Partial<Record<WidgetMediaPermission, boolean>>;

/**
 * The user's answer to a prompt, sent on {@link RESPONSE_CHANNEL}.
 * Permissions not in `approved` were refused. With `remember` the answers are saved for the origin,
 * otherwise approved permissions last as long as a frame from the origin is open and refused ones
 * will be asked about again.
 * Undefined means the prompt was closed without an answer, which refuses the request and saves nothing.
 */
type WidgetPermissionResult = { approved: WidgetMediaPermission[]; remember: boolean } | undefined;

function isPromptResult(result: unknown): result is WidgetPermissionResult {
    if (result === undefined) return true;
    if (typeof result !== "object" || result === null) return false;
    const { approved, remember } = result as Record<string, unknown>;
    return (
        typeof remember === "boolean" &&
        Array.isArray(approved) &&
        approved.every((permission) => MEDIA_PERMISSIONS.includes(permission))
    );
}

/** The payload of a {@link PROMPT_CHANNEL} message */
interface WidgetPermissionPrompt {
    id: string;
    origin: string;
    permissions: WidgetMediaPermission[];
}

interface PendingPrompt {
    /** Identifies prompts asking the same origin the same question, so that we only show one */
    key: string;
    promise: Promise<WidgetPermissionResult>;
    resolve: (result: WidgetPermissionResult) => void;
}

/** A grant the user did not ask to remember, which lasts as long as one of the frames it was granted to */
interface OneTimeGrant {
    permissions: Set<WidgetMediaPermission>;
    frames: WebFrameMain[];
}

/**
 * Get the user's saved camera/microphone answers for widgets, by origin.
 * True means always allow, false never allow, and a missing entry means ask.
 */
export function getWidgetMediaPermissions(): Record<string, WidgetMediaDecisions> {
    const permissions = Store.instance?.get("widgetMediaPermissions");
    return typeof permissions === "object" && permissions !== null && !Array.isArray(permissions) ? permissions : {};
}

/**
 * Merge the given answers into the saved answers for an origin, removing the origin if nothing is left.
 * Origins contain dots, which electron-store treats as nested paths, so the whole record is written at once.
 */
function saveDecisions(origin: string, decisions: WidgetMediaDecisions): void {
    const store = Store.instance;
    if (!store) return;
    const { [origin]: existing, ...others } = getWidgetMediaPermissions();
    const updated: WidgetMediaDecisions = {};
    for (const permission of MEDIA_PERMISSIONS) {
        const allowed = permission in decisions ? decisions[permission] : existing?.[permission];
        if (allowed !== undefined) updated[permission] = allowed;
    }
    store.set("widgetMediaPermissions", Object.keys(updated).length > 0 ? { ...others, [origin]: updated } : others);
}

/**
 * Change the user's saved answer for one origin and permission.
 * Undefined forgets the answer, so the user is asked again next time.
 * This only affects later requests, a widget already using the device keeps it until it is closed.
 */
export function setWidgetMediaPermission(origin: string, permission: string, allowed: boolean | undefined): void {
    if (!MEDIA_PERMISSIONS.includes(permission as WidgetMediaPermission)) return;
    saveDecisions(origin, { [permission]: allowed });
}

/**
 * Get the origin of a URL in the same form as {@link WebFrameMain.origin}.
 * Node's URL gives an opaque origin for the `vector` scheme, whereas Chromium treats it as a standard scheme,
 * so this builds the origin by hand.
 */
function parseOrigin(url: string | undefined): string | undefined {
    if (!url) return undefined;
    try {
        const parsed = new URL(url);
        if (parsed.protocol === "blob:") return parseOrigin(parsed.pathname);
        if (!parsed.host) return undefined;
        return `${parsed.protocol}//${parsed.host}`;
    } catch {
        return undefined;
    }
}

function mediaTypesToPermissions(mediaTypes: Array<"video" | "audio" | "unknown"> = []): WidgetMediaPermission[] {
    const permissions: WidgetMediaPermission[] = [];
    if (mediaTypes.includes("video") || mediaTypes.includes("unknown")) permissions.push("camera");
    if (mediaTypes.includes("audio") || mediaTypes.includes("unknown")) permissions.push("microphone");
    return permissions;
}

function isFrameAlive(frame: WebFrameMain, origin: string): boolean {
    return !frame.isDestroyed() && !frame.detached && frame.origin === origin;
}

/**
 * Decides which frames in the main window may use the camera, microphone and other permission-gated features.
 *
 * Electron grants every permission to every frame unless told otherwise, unlike a browser which asks the user.
 * Widgets are iframes in the main window, so without this any widget could use the camera and microphone
 * without the user knowing.
 *
 * - Element itself, and anything bundled with it such as Element Call, is trusted.
 * - The configured Jitsi server is trusted when it is embedded by our Jitsi wrapper.
 * - Any other origin is asked about the camera and microphone via the renderer, and refused everything else.
 *
 * Like a browser, answers are kept per origin and shared by every frame from that origin.
 */
class MediaPermissionManager {
    private readonly pendingPrompts = new Map<string, PendingPrompt>();
    private readonly oneTimeGrants = new Map<string, OneTimeGrant>();

    public constructor(private readonly window: BrowserWindow) {}

    /** Install the permission handlers on the window's session and listen for the renderer's answers */
    public register(): void {
        const { webContents } = this.window;
        webContents.session.setPermissionRequestHandler(this.onPermissionRequest);
        webContents.session.setPermissionCheckHandler(this.onPermissionCheck);
        ipcMain.on(RESPONSE_CHANNEL, this.onPromptResponse);

        // The renderer forgets about any prompts it was showing when it navigates or crashes,
        // so refuse those requests rather than leaving them waiting forever.
        webContents.on("did-navigate", this.onRendererReset);
        webContents.on("render-process-gone", this.onRendererReset);
        webContents.on("destroyed", this.onRendererReset);
    }

    private onPermissionRequest = (
        webContents: WebContents,
        permission: string,
        callback: (granted: boolean) => void,
        details: PermissionRequest | MediaAccessPermissionRequest,
    ): void => {
        const securityOrigin = "securityOrigin" in details ? details.securityOrigin : undefined;
        const origin = parseOrigin(securityOrigin || details.requestingUrl);
        if (!origin) return callback(false);
        if (this.isTrustedOrigin(webContents, origin)) return callback(true);

        switch (permission) {
            case "display-capture":
                // Screen sharing already makes the user pick what to share via setDisplayMediaRequestHandler
                return callback(true);
            case "media":
                return this.onMediaRequest(webContents, origin, details, callback);
            default:
                return callback(false);
        }
    };

    /**
     * Synchronous check used by Chromium before a request, and by APIs such as `navigator.permissions.query()`
     * and `enumerateDevices()`. It must agree with {@link onPermissionRequest} or widgets can learn about
     * devices they were never given access to.
     */
    private onPermissionCheck = (
        webContents: WebContents | null,
        permission: string,
        requestingOrigin: string,
        details: PermissionCheckHandlerHandlerDetails,
    ): boolean => {
        const origin = parseOrigin(details.securityOrigin || requestingOrigin);
        if (!origin) return false;
        if (this.isTrustedOrigin(webContents, origin)) return true;

        switch (permission) {
            case "display-capture":
                return true;
            case "media":
                return mediaTypesToPermissions([details.mediaType ?? "unknown"]).every((permission) =>
                    this.isGranted(origin, permission),
                );
            default:
                return false;
        }
    };

    private onMediaRequest(
        webContents: WebContents,
        origin: string,
        details: MediaAccessPermissionRequest,
        callback: (granted: boolean) => void,
    ): void {
        const requested = mediaTypesToPermissions(details.mediaTypes);
        if (requested.length === 0) return callback(false);

        const saved = getWidgetMediaPermissions()[origin] ?? {};
        if (requested.some((permission) => saved[permission] === false)) return callback(false);

        // Only ask about the devices the user has not already allowed
        const missing = requested.filter((permission) => !this.isGranted(origin, permission));
        if (missing.length === 0) return callback(true);

        void (async (): Promise<void> => {
            callback(await this.promptAndApply(webContents, origin, missing));
        })();
    }

    /** Ask the user, save their answer, and return whether the request should be allowed */
    private async promptAndApply(
        webContents: WebContents,
        origin: string,
        permissions: WidgetMediaPermission[],
    ): Promise<boolean> {
        const result = await this.prompt(webContents, origin, permissions);
        if (!result) return false;

        const approved = permissions.filter((permission) => result.approved.includes(permission));
        if (result.remember) {
            saveDecisions(
                origin,
                Object.fromEntries(permissions.map((permission) => [permission, approved.includes(permission)])),
            );
        } else if (approved.length > 0) {
            this.addOneTimeGrant(webContents, origin, approved);
        }
        // The request is all-or-nothing, the widget can ask again for just the devices it was given
        return approved.length === permissions.length;
    }

    private isTrustedOrigin(webContents: WebContents | null, origin: string): boolean {
        if (origin === APP_ORIGIN) return true;

        const jitsiDomain = getConfig()?.jitsi?.preferred_domain || DEFAULT_JITSI_DOMAIN;
        if (origin !== `https://${jitsiDomain}`) return false;
        if (!webContents || webContents.isDestroyed()) return false;

        // Any widget can embed the Jitsi server and join a meeting of the attacker's choosing,
        // so only trust it when every frame from it was embedded by our own Jitsi wrapper.
        const frames = webContents.mainFrame.framesInSubtree.filter((frame) => frame.origin === origin);
        return frames.length > 0 && frames.every((frame) => this.isJitsiWrapper(frame.parent));
    }

    private isJitsiWrapper(frame: WebFrameMain | null): boolean {
        if (frame?.origin !== APP_ORIGIN) return false;
        try {
            return new URL(frame.url).pathname === JITSI_WRAPPER_PATH;
        } catch {
            return false;
        }
    }

    private isGranted(origin: string, permission: WidgetMediaPermission): boolean {
        return getWidgetMediaPermissions()[origin]?.[permission] === true || this.hasOneTimeGrant(origin, permission);
    }

    private hasOneTimeGrant(origin: string, permission: WidgetMediaPermission): boolean {
        const grant = this.oneTimeGrants.get(origin);
        if (!grant) return false;
        if (!grant.frames.some((frame) => isFrameAlive(frame, origin))) {
            this.oneTimeGrants.delete(origin);
            return false;
        }
        return grant.permissions.has(permission);
    }

    /**
     * Allow the origin to use the given devices until every frame currently open from it has closed or
     * navigated away, like "allow this time" in a browser.
     */
    private addOneTimeGrant(webContents: WebContents, origin: string, permissions: WidgetMediaPermission[]): void {
        if (webContents.isDestroyed()) return;
        const frames = webContents.mainFrame.framesInSubtree.filter((frame) => frame.origin === origin);
        const existing = this.oneTimeGrants.get(origin);
        if (existing && existing.frames.some((frame) => isFrameAlive(frame, origin))) {
            permissions.forEach((permission) => existing.permissions.add(permission));
            existing.frames.push(...frames.filter((frame) => !existing.frames.includes(frame)));
        } else {
            this.oneTimeGrants.set(origin, { permissions: new Set(permissions), frames });
        }
    }

    private prompt(
        webContents: WebContents,
        origin: string,
        permissions: WidgetMediaPermission[],
    ): Promise<WidgetPermissionResult> {
        const key = `${origin}|${permissions.join(",")}`;
        for (const pending of this.pendingPrompts.values()) {
            if (pending.key === key) return pending.promise;
        }
        if (webContents.isDestroyed()) return Promise.resolve(undefined);

        const id = randomUUID();
        const { promise, resolve } = Promise.withResolvers<WidgetPermissionResult>();
        this.pendingPrompts.set(id, { key, promise, resolve });
        webContents.send(PROMPT_CHANNEL, { id, origin, permissions } satisfies WidgetPermissionPrompt);
        return promise;
    }

    private onPromptResponse = (event: IpcMainEvent, id: unknown, result: unknown): void => {
        // Only Element's own top-level frame may answer, never a widget
        if (this.window.isDestroyed() || event.sender.id !== this.window.webContents.id) return;
        if (!event.senderFrame || event.senderFrame.parent !== null) return;
        if (typeof id !== "string" || !isPromptResult(result)) return;

        const pending = this.pendingPrompts.get(id);
        if (!pending) return;
        this.pendingPrompts.delete(id);
        pending.resolve(result);
    };

    private onRendererReset = (): void => {
        for (const pending of this.pendingPrompts.values()) {
            pending.resolve(undefined);
        }
        this.pendingPrompts.clear();
    };
}

/**
 * Ask the user before widgets in the given window use the camera or microphone, and refuse widgets
 * every other permission-gated feature. Must be called before the window loads any content.
 */
export function setupMediaPermissions(window: BrowserWindow): void {
    new MediaPermissionManager(window).register();
}
