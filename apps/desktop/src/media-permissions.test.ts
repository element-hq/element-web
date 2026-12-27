/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { expect, describe, it, beforeEach, vi } from "vitest";
import type { BrowserWindow } from "electron";

import { getConfig } from "./config.js";

const { ipcHandlers, storeData } = vi.hoisted(() => ({
    ipcHandlers: {} as Record<string, (...args: unknown[]) => void>,
    storeData: {} as Record<string, unknown>,
}));

vi.mock("electron", () => ({
    ipcMain: {
        on: vi.fn((channel: string, cb: (...args: unknown[]) => void) => {
            ipcHandlers[channel] = cb;
        }),
    },
}));
vi.mock("./store.js", () => ({
    default: {
        instance: {
            get: (key: string) => storeData[key],
            set: (key: string, value: unknown) => {
                storeData[key] = value;
            },
        },
    },
}));
vi.mock("./config.js", () => ({ getConfig: vi.fn() }));

const { setupMediaPermissions, getWidgetMediaPermissions, setWidgetMediaPermission } =
    await import("./media-permissions.js");

const APP = "vector://vector";
const WIDGET = "https://widget.example.org";
const JITSI = "https://jitsi.example.org";

interface FakeFrame {
    origin: string;
    url: string;
    parent: FakeFrame | null;
    detached: boolean;
    isDestroyed: () => boolean;
}

/** Node's URL gives an opaque origin for the vector scheme, unlike Chromium, so build it by hand */
function originOf(url: string): string {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
}

function makeFrame(url: string, parent: FakeFrame | null): FakeFrame {
    return { origin: originOf(url), url, parent, detached: false, isDestroyed: () => false };
}

type RequestHandler = (
    webContents: unknown,
    permission: string,
    callback: (granted: boolean) => void,
    details: Record<string, unknown>,
) => void;
type CheckHandler = (
    webContents: unknown,
    permission: string,
    requestingOrigin: string,
    details: Record<string, unknown>,
) => boolean;

function setup() {
    const mainFrame = makeFrame(`${APP}/webapp/`, null);
    const frames: FakeFrame[] = [mainFrame];
    const listeners: Record<string, (...args: unknown[]) => void> = {};
    let onRequest!: RequestHandler;
    let onCheck!: CheckHandler;

    const webContents = {
        id: 1,
        isDestroyed: () => false,
        send: vi.fn(),
        on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
            listeners[event] = cb;
        }),
        mainFrame: {
            get framesInSubtree() {
                return frames;
            },
        },
        session: {
            setPermissionRequestHandler: vi.fn((handler: RequestHandler) => {
                onRequest = handler;
            }),
            setPermissionCheckHandler: vi.fn((handler: CheckHandler) => {
                onCheck = handler;
            }),
        },
    };
    const window = { isDestroyed: () => false, webContents } as unknown as BrowserWindow;
    setupMediaPermissions(window);

    /** Make a permission request and return the result, or "pending" if it is waiting on a prompt */
    async function request(
        permission: string,
        details: Record<string, unknown>,
    ): Promise<{ result: Promise<boolean>; settled: () => boolean | "pending" }> {
        let settled: boolean | "pending" = "pending";
        const result = new Promise<boolean>((resolve) => {
            onRequest(webContents, permission, resolve, details);
        });
        void result.then((granted) => (settled = granted));
        await Promise.resolve();
        return { result, settled: () => settled };
    }

    function respond(result: unknown, id = webContents.send.mock.lastCall?.[1].id, senderFrame = mainFrame): void {
        ipcHandlers["widgetPermissionResponse"]({ sender: { id: 1 }, senderFrame }, id, result);
    }

    function addFrame(url: string, parent = mainFrame): FakeFrame {
        const frame = makeFrame(url, parent);
        frames.push(frame);
        return frame;
    }

    return {
        webContents,
        mainFrame,
        listeners,
        request,
        respond,
        addFrame,
        check: (...args: Parameters<CheckHandler>) => onCheck(...args),
    };
}

const ALLOW_ONCE = { approved: ["camera", "microphone"], remember: false };
const ALLOW_ALWAYS = { approved: ["camera", "microphone"], remember: true };
const DENY_ALWAYS = { approved: [], remember: true };

const mediaRequest = (url = `${WIDGET}/index.html`, mediaTypes = ["video", "audio"]) => ({
    requestingUrl: url,
    securityOrigin: `${originOf(url)}/`,
    isMainFrame: false,
    mediaTypes,
});
const mediaCheck = (url = `${WIDGET}/index.html`, mediaType = "video") => ({
    requestingUrl: url,
    securityOrigin: `${originOf(url)}/`,
    isMainFrame: false,
    mediaType,
});

describe("setupMediaPermissions", () => {
    beforeEach(() => {
        for (const key of Object.keys(storeData)) delete storeData[key];
        vi.mocked(getConfig).mockReturnValue({ jitsi: { preferred_domain: "jitsi.example.org" } } as ReturnType<
            typeof getConfig
        >);
    });

    it("allows Element itself everything", async () => {
        const { request, check } = setup();
        for (const permission of ["media", "notifications", "clipboard-read", "fullscreen"]) {
            const { result } = await request(permission, mediaRequest(`${APP}/webapp/`));
            await expect(result).resolves.toBe(true);
            expect(check(null, permission, `${APP}/`, { isMainFrame: true })).toBe(true);
        }
    });

    it("refuses widgets clipboard, fullscreen and other permissions without asking", async () => {
        const { request, check, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        for (const permission of ["clipboard-read", "clipboard-sanitized-write", "fullscreen", "notifications"]) {
            const { result } = await request(permission, { requestingUrl: `${WIDGET}/index.html`, isMainFrame: false });
            await expect(result).resolves.toBe(false);
            expect(check(webContents, permission, `${WIDGET}/`, { isMainFrame: false })).toBe(false);
        }
        expect(webContents.send).not.toHaveBeenCalled();
    });

    it("leaves screen sharing to the screen picker", async () => {
        const { request } = setup();
        const { result } = await request("display-capture", { requestingUrl: `${WIDGET}/`, isMainFrame: false });
        await expect(result).resolves.toBe(true);
    });

    it("asks the renderer before a widget uses the camera and microphone", async () => {
        const { request, respond, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);

        const { result, settled } = await request("media", mediaRequest());
        expect(settled()).toBe("pending");
        expect(webContents.send).toHaveBeenCalledWith("widgetPermissionRequest", {
            id: expect.any(String),
            origin: WIDGET,
            permissions: ["camera", "microphone"],
        });

        respond(ALLOW_ONCE);
        await expect(result).resolves.toBe(true);
    });

    it("refuses the request when the prompt is dismissed", async () => {
        const { request, respond, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        const { result } = await request("media", mediaRequest());
        respond(undefined);
        await expect(result).resolves.toBe(false);
        expect(storeData["widgetMediaPermissions"]).toBeUndefined();
    });

    it("saves 'always allow' for the origin and stops asking", async () => {
        const { request, respond, check, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        const first = await request("media", mediaRequest());
        respond(ALLOW_ALWAYS);
        await expect(first.result).resolves.toBe(true);
        expect(getWidgetMediaPermissions()).toEqual({ [WIDGET]: { camera: true, microphone: true } });

        webContents.send.mockClear();
        const second = await request("media", mediaRequest());
        await expect(second.result).resolves.toBe(true);
        expect(webContents.send).not.toHaveBeenCalled();
        expect(check(webContents, "media", `${WIDGET}/`, mediaCheck())).toBe(true);
    });

    it("applies an answer to every frame from the same origin, like a browser", async () => {
        setWidgetMediaPermission(WIDGET, "camera", true);
        const { request, check, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/a`);
        addFrame(`${WIDGET}/b`);

        const { result } = await request("media", mediaRequest(`${WIDGET}/b`, ["video"]));
        await expect(result).resolves.toBe(true);
        expect(webContents.send).not.toHaveBeenCalled();
        expect(check(webContents, "media", `${WIDGET}/`, mediaCheck(`${WIDGET}/a`))).toBe(true);
    });

    it("asks separately for each origin", async () => {
        setWidgetMediaPermission(WIDGET, "camera", true);
        const { request, webContents, addFrame } = setup();
        addFrame("https://other.example.org/");

        const { settled } = await request("media", mediaRequest("https://other.example.org/", ["video"]));
        expect(settled()).toBe("pending");
        expect(webContents.send).toHaveBeenCalledWith(
            "widgetPermissionRequest",
            expect.objectContaining({ origin: "https://other.example.org" }),
        );
    });

    it("saves 'never allow' and stops asking", async () => {
        const { request, respond, check, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        const first = await request("media", mediaRequest());
        respond(DENY_ALWAYS);
        await expect(first.result).resolves.toBe(false);

        webContents.send.mockClear();
        const second = await request("media", mediaRequest());
        await expect(second.result).resolves.toBe(false);
        expect(webContents.send).not.toHaveBeenCalled();
        expect(check(webContents, "media", `${WIDGET}/`, mediaCheck(undefined, "audio"))).toBe(false);
    });

    it("only asks about devices which have not been allowed yet", async () => {
        setWidgetMediaPermission(WIDGET, "camera", true);
        const { request, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        await request("media", mediaRequest());
        expect(webContents.send).toHaveBeenCalledWith(
            "widgetPermissionRequest",
            expect.objectContaining({ permissions: ["microphone"] }),
        );
    });

    it("keeps 'allow this time' only while a frame from the origin is open", async () => {
        const { request, respond, check, webContents, addFrame } = setup();
        const frame = addFrame(`${WIDGET}/index.html`);
        const first = await request("media", mediaRequest(undefined, ["audio"]));
        respond(ALLOW_ONCE);
        await expect(first.result).resolves.toBe(true);
        expect(storeData["widgetMediaPermissions"]).toBeUndefined();

        webContents.send.mockClear();
        const second = await request("media", mediaRequest(undefined, ["audio"]));
        await expect(second.result).resolves.toBe(true);
        expect(webContents.send).not.toHaveBeenCalled();

        frame.detached = true;
        expect(check(webContents, "media", `${WIDGET}/`, mediaCheck(undefined, "audio"))).toBe(false);
    });

    it("saves a partial answer and refuses the request until the widget asks for less", async () => {
        const { request, respond, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        const first = await request("media", mediaRequest());
        respond({ approved: ["microphone"], remember: true });
        await expect(first.result).resolves.toBe(false);
        expect(getWidgetMediaPermissions()).toEqual({ [WIDGET]: { camera: false, microphone: true } });

        webContents.send.mockClear();
        const audioOnly = await request("media", mediaRequest(undefined, ["audio"]));
        await expect(audioOnly.result).resolves.toBe(true);
        expect(webContents.send).not.toHaveBeenCalled();
    });

    it("does not save or grant anything refused without remembering", async () => {
        const { request, respond, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        const first = await request("media", mediaRequest());
        respond({ approved: [], remember: false });
        await expect(first.result).resolves.toBe(false);
        expect(storeData["widgetMediaPermissions"]).toBeUndefined();

        webContents.send.mockClear();
        await request("media", mediaRequest());
        expect(webContents.send).toHaveBeenCalled();
    });

    it("shows a single prompt for repeated identical requests", async () => {
        const { request, respond, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        const first = await request("media", mediaRequest());
        const second = await request("media", mediaRequest());
        expect(webContents.send).toHaveBeenCalledTimes(1);
        respond(ALLOW_ONCE);
        await expect(first.result).resolves.toBe(true);
        await expect(second.result).resolves.toBe(true);
    });

    it("ignores answers which are invalid or do not come from Element's top-level frame", async () => {
        const { request, respond, addFrame } = setup();
        const widgetFrame = addFrame(`${WIDGET}/index.html`);
        const { settled } = await request("media", mediaRequest());
        respond(ALLOW_ALWAYS, undefined, widgetFrame);
        respond({ approved: ["clipboard-read"], remember: true });
        respond({ approved: [], remember: "yes" });
        await Promise.resolve();
        expect(settled()).toBe("pending");
        expect(storeData["widgetMediaPermissions"]).toBeUndefined();
    });

    it("refuses pending requests when the renderer navigates", async () => {
        const { request, listeners, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        const { result } = await request("media", mediaRequest());
        listeners["did-navigate"]();
        await expect(result).resolves.toBe(false);
    });

    describe("Jitsi", () => {
        it("trusts the configured Jitsi server when embedded by Element's Jitsi wrapper", async () => {
            const { request, addFrame, webContents } = setup();
            const wrapper = addFrame(`${APP}/webapp/jitsi.html#conferenceDomain=jitsi.example.org`);
            addFrame(`${JITSI}/room`, wrapper);
            const { result } = await request("media", mediaRequest(`${JITSI}/room`));
            await expect(result).resolves.toBe(true);
            expect(webContents.send).not.toHaveBeenCalled();
        });

        it("asks about the configured Jitsi server when a widget embeds it directly", async () => {
            const { request, addFrame, webContents } = setup();
            const wrapper = addFrame(`${APP}/webapp/jitsi.html`);
            addFrame(`${JITSI}/room`, wrapper);
            const attacker = addFrame("https://attacker.example.org/");
            addFrame(`${JITSI}/attacker-room`, attacker);
            const { settled } = await request("media", mediaRequest(`${JITSI}/attacker-room`));
            expect(settled()).toBe("pending");
            expect(webContents.send).toHaveBeenCalledWith(
                "widgetPermissionRequest",
                expect.objectContaining({ origin: JITSI }),
            );
        });

        it("asks about a Jitsi server chosen by the widget", async () => {
            const { request, addFrame, webContents } = setup();
            const wrapper = addFrame(`${APP}/webapp/jitsi.html#conferenceDomain=widget.example.org`);
            addFrame(`${WIDGET}/room`, wrapper);
            await request("media", mediaRequest(`${WIDGET}/room`));
            expect(webContents.send).toHaveBeenCalled();
        });
    });
});

describe("managing saved widget media permissions", () => {
    beforeEach(() => {
        for (const key of Object.keys(storeData)) delete storeData[key];
    });

    it("returns nothing when no answers are saved", () => {
        expect(getWidgetMediaPermissions()).toEqual({});
    });

    it("ignores saved data in an unexpected format", () => {
        storeData["widgetMediaPermissions"] = [{ origin: WIDGET, camera: true }];
        expect(getWidgetMediaPermissions()).toEqual({});
    });

    it("changes and forgets saved answers", () => {
        setWidgetMediaPermission(WIDGET, "camera", true);
        setWidgetMediaPermission(WIDGET, "microphone", false);
        expect(getWidgetMediaPermissions()).toEqual({ [WIDGET]: { camera: true, microphone: false } });

        setWidgetMediaPermission(WIDGET, "camera", false);
        expect(getWidgetMediaPermissions()).toEqual({ [WIDGET]: { camera: false, microphone: false } });

        setWidgetMediaPermission(WIDGET, "camera", undefined);
        expect(getWidgetMediaPermissions()).toEqual({ [WIDGET]: { microphone: false } });

        // The origin is dropped once nothing is saved for it
        setWidgetMediaPermission(WIDGET, "microphone", undefined);
        expect(getWidgetMediaPermissions()).toEqual({});
    });

    it("keeps answers for different origins separate", () => {
        setWidgetMediaPermission(WIDGET, "camera", true);
        setWidgetMediaPermission("https://other.example.org", "camera", false);
        expect(getWidgetMediaPermissions()).toEqual({
            [WIDGET]: { camera: true },
            "https://other.example.org": { camera: false },
        });
    });

    it("ignores unknown permissions", () => {
        setWidgetMediaPermission(WIDGET, "clipboard-read", true);
        expect(getWidgetMediaPermissions()).toEqual({});
    });

    it("asks again after a saved answer is forgotten", async () => {
        setWidgetMediaPermission(WIDGET, "camera", false);
        const { request, webContents, addFrame } = setup();
        addFrame(`${WIDGET}/index.html`);
        const refused = await request("media", mediaRequest(undefined, ["video"]));
        await expect(refused.result).resolves.toBe(false);
        expect(webContents.send).not.toHaveBeenCalled();

        setWidgetMediaPermission(WIDGET, "camera", undefined);
        const asked = await request("media", mediaRequest(undefined, ["video"]));
        expect(asked.settled()).toBe("pending");
        expect(webContents.send).toHaveBeenCalled();
    });
});
