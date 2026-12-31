/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { expect, describe, it, beforeEach, afterEach, vi } from "vitest";
import { desktopCapturer, nativeImage, TouchBar } from "electron";

import { getConfig } from "./config.js";
import { consumeDisplayMediaCallback } from "./displayMediaCallback.js";
import { clearData } from "./store.js";
import { setWidgetMediaPermission } from "./media-permissions.js";
import { mainProcessLog } from "./main-process-log.js";
import { takePipWindowRequest } from "./pip-window.js";

const ORIGIN = "https://widget.example.org";

const { ipcHandlers, mockStore, send, randomArray, defaultSession } = vi.hoisted(() => ({
    ipcHandlers: {} as Record<string, (...args: unknown[]) => unknown>,
    defaultSession: {
        setSpellCheckerEnabled: vi.fn<(enable: boolean) => void>(),
        setSpellCheckerLanguages: vi.fn<(languages: string[]) => void>(),
        getSpellCheckerLanguages: vi.fn<() => string[]>(),
        availableSpellCheckerLanguages: [] as string[],
    },
    mockStore: {
        isSecretUndecryptable: vi.fn<(key: string) => Promise<boolean>>(),
        setSecret: vi.fn<(key: string, secret: string) => Promise<void>>(),
        getSecret: vi.fn<(key: string) => Promise<string | undefined>>(),
        deleteSecret: vi.fn<(key: string) => Promise<void>>(),
        set: vi.fn<(key: string, value: unknown) => void>(),
        get: vi.fn<(key: string) => unknown>(),
    },
    send: vi.fn(),
    randomArray: vi.fn<(len: number) => Promise<string>>(),
}));

vi.mock("electron", () => ({
    app: { getVersion: vi.fn(() => "1.0.0") },
    autoUpdater: { getFeedURL: vi.fn() },
    desktopCapturer: { getSources: vi.fn() },
    ipcMain: {
        on: vi.fn((channel: string, cb: (...a: unknown[]) => unknown) => {
            ipcHandlers[channel] = cb;
        }),
        once: vi.fn((channel: string, cb: (...a: unknown[]) => unknown) => {
            ipcHandlers[channel] = cb;
        }),
        handle: vi.fn((channel: string, cb: (...a: unknown[]) => unknown) => {
            ipcHandlers[channel] = cb;
        }),
    },
    powerSaveBlocker: { isStarted: vi.fn(), start: vi.fn(), stop: vi.fn() },
    TouchBar: class {
        static TouchBarPopover = class {};
        static TouchBarButton = vi.fn(function () {});
    },
    nativeImage: { createFromBuffer: vi.fn() },
    session: { defaultSession },
}));

vi.mock("./store.js", () => ({
    default: { instance: mockStore },
    clearData: vi.fn(),
    SafeStorageDecryptionError: class SafeStorageDecryptionError extends Error {
        public override name = "SafeStorageDecryptionError";
    },
}));
vi.mock("./utils.js", () => ({ randomArray }));
vi.mock("./displayMediaCallback.js", () => ({
    consumeDisplayMediaCallback: vi.fn(),
}));
vi.mock("./config.js");
vi.mock("./media-permissions.js", () => ({
    getWidgetMediaPermissions: vi.fn(() => ({ "https://widget.example.org": { camera: true } })),
    setWidgetMediaPermission: vi.fn(),
}));

await import("./ipc.js");

const ARGS = ["@alice:example.org", "DEVICEID"];

async function callIpc(name: string, id = 1, args: unknown[] = ARGS): Promise<void> {
    await ipcHandlers["ipcCall"]({}, { id, name, args });
}

describe("ipc pickle key handling", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        randomArray.mockResolvedValue("GENERATEDKEY");
        (global as unknown as { mainWindow: unknown }).mainWindow = { webContents: { send } };
    });

    describe("createPickleKey", () => {
        it("refuses to overwrite an existing but undecryptable pickle key", async () => {
            mockStore.isSecretUndecryptable.mockResolvedValue(true);

            await callIpc("createPickleKey", 7);

            expect(mockStore.setSecret).not.toHaveBeenCalled();
            expect(send).toHaveBeenCalledWith("ipcReply", { id: 7, reply: null });
        });

        it("creates and stores a new pickle key when none is present", async () => {
            mockStore.isSecretUndecryptable.mockResolvedValue(false);

            await callIpc("createPickleKey", 8);

            expect(mockStore.setSecret).toHaveBeenCalledWith("@alice:example.org|DEVICEID", "GENERATEDKEY");
            expect(send).toHaveBeenCalledWith("ipcReply", { id: 8, reply: "GENERATEDKEY" });
        });
    });

    describe("getPickleKey", () => {
        beforeEach(() => {
            vi.spyOn(console, "error").mockImplementation(() => {});
        });

        afterEach(() => {
            vi.mocked(console.error).mockRestore();
        });

        it("returns the stored pickle key", async () => {
            mockStore.getSecret.mockResolvedValue("STOREDKEY");

            await callIpc("getPickleKey", 9);

            expect(send).toHaveBeenCalledWith("ipcReply", { id: 9, reply: "STOREDKEY" });
        });

        it("returns null when no pickle key is stored", async () => {
            mockStore.getSecret.mockResolvedValue(undefined);

            await callIpc("getPickleKey", 10);

            expect(send).toHaveBeenCalledWith("ipcReply", { id: 10, reply: null });
        });

        it("replies with an error, rather than null, when getSecret throws", async () => {
            mockStore.getSecret.mockRejectedValue(new Error("safeStorage unavailable"));

            await callIpc("getPickleKey", 11);

            expect(send).toHaveBeenCalledWith("ipcReply", {
                id: 11,
                error: { name: "Error", message: "safeStorage unavailable" },
            });
        });

        it("replies with an error when the secret is present but cannot be decrypted", async () => {
            const { SafeStorageDecryptionError } = await import("./store.js");
            mockStore.getSecret.mockRejectedValue(
                new SafeStorageDecryptionError("Failed to decrypt safeStorage secret"),
            );

            await callIpc("getPickleKey", 12);

            expect(send).toHaveBeenCalledWith("ipcReply", {
                id: 12,
                error: {
                    name: "SafeStorageDecryptionError",
                    message: "Failed to decrypt safeStorage secret",
                },
            });
        });
    });
});

describe("ipcCall: createPipWindowName", () => {
    const webContents = { send };
    const mainFrame = { parent: null };

    beforeEach(() => {
        vi.clearAllMocks();
        (global as unknown as { mainWindow: unknown }).mainWindow = { webContents };
    });

    it("gives the main window's top-level frame the name its Picture-in-Picture window may have", async () => {
        await ipcHandlers["ipcCall"](
            { sender: webContents, senderFrame: mainFrame },
            { id: 1, name: "createPipWindowName" },
        );

        const frameName = send.mock.lastCall?.[1].reply;
        expect(send).toHaveBeenCalledWith("ipcReply", { id: 1, reply: expect.stringMatching(/^element-call-pip-.+/) });
        expect(takePipWindowRequest({ url: "about:blank", frameName })).toBe(true);
    });

    it.each([
        ["a frame inside the main window", { sender: webContents, senderFrame: { parent: mainFrame } }],
        ["a frame that is gone", { sender: webContents, senderFrame: null }],
        ["another window", { sender: { send }, senderFrame: mainFrame }],
    ])("gives %s no name", async (_name, event) => {
        await ipcHandlers["ipcCall"](event, { id: 2, name: "createPipWindowName" });

        expect(send).toHaveBeenCalledWith("ipcReply", { id: 2, reply: undefined, error: expect.any(String) });
    });
});

describe("getConfig", () => {
    it("should call config.getConfig and return the value", async () => {
        const config = { brand: "BRAND", help_url: "HELP_URL", web_base_url: "WEB_BASE_URL" };
        vi.mocked(getConfig).mockReturnValue(config);

        const handler = ipcHandlers["getConfig"];
        expect(handler).toBeDefined();

        expect(handler({})).toStrictEqual(config);
        expect(getConfig).toHaveBeenCalled();
    });
});

describe("ipcCall: getDesktopCapturerSources", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(desktopCapturer.getSources).mockReset();
        vi.spyOn(console, "error").mockImplementation(() => {});
        (global as unknown as { mainWindow: unknown }).mainWindow = { webContents: { send } };
    });

    afterEach(() => {
        vi.mocked(console.error).mockRestore();
    });

    it("maps the native sources to id/name/thumbnailURL", async () => {
        vi.mocked(desktopCapturer.getSources).mockResolvedValue([
            { id: "screen:1", name: "Screen 1", thumbnail: { toDataURL: (): string => "data:thumb" } },
        ] as never);

        await callIpc("getDesktopCapturerSources", 11, [{ types: ["screen"] }]);

        expect(send).toHaveBeenCalledWith("ipcReply", {
            id: 11,
            reply: [{ id: "screen:1", name: "Screen 1", thumbnailURL: "data:thumb" }],
        });
    });

    it("replies with an empty list rather than leaving the picker awaiting when getSources rejects", async () => {
        vi.mocked(desktopCapturer.getSources).mockRejectedValue(new Error("native failure"));

        await callIpc("getDesktopCapturerSources", 12, [{}]);

        expect(send).toHaveBeenCalledWith("ipcReply", { id: 12, reply: [] });
    });
});

describe("ipcCall: clearStorage", () => {
    const session = { flushStorageData: vi.fn(), clearStorageData: vi.fn() };

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(clearData).mockReset();
        (global as unknown as { mainWindow: unknown }).mainWindow = { webContents: { send, session } };
    });

    it("clears data for the window's session without relaunching", async () => {
        await callIpc("clearStorage", 15, []);

        expect(clearData).toHaveBeenCalledExactlyOnceWith(session);
        expect(send).toHaveBeenCalledWith("ipcReply", { id: 15, reply: null });
    });
});

describe("getMainProcessLogs", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("returns the contents of the main process log", async () => {
        vi.spyOn(mainProcessLog, "read").mockResolvedValue("2026-11-25T09:15:11.007Z I hello\n");

        await expect(ipcHandlers["getMainProcessLogs"]({})).resolves.toBe("2026-11-25T09:15:11.007Z I hello\n");
    });
});

describe("ipcCall: breadcrumbs", () => {
    const session = { fetch: vi.fn<typeof fetch>() };

    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
        vi.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
        (global as unknown as { mainWindow: unknown }).mainWindow = {
            webContents: { send, session },
            setTouchBar: vi.fn(),
        };
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("loads avatars through the window session so authenticated media interception applies", async () => {
        const avatarUrl = "https://example.org/_matrix/media/v3/thumbnail/example.org/avatar";
        const bytes = new Uint8Array([1, 2, 3]);
        session.fetch.mockResolvedValue(new Response(bytes));
        const icon = {} as Electron.NativeImage;
        vi.mocked(nativeImage.createFromBuffer).mockReturnValue(icon);

        await callIpc("breadcrumbs", 16, [
            [
                { roomId: "!room:example.org", avatarUrl, initial: "R" },
                { roomId: "!no-avatar:example.org", avatarUrl: null, initial: "N" },
            ],
        ]);

        expect(session.fetch).toHaveBeenCalledExactlyOnceWith(avatarUrl);
        expect(global.fetch).not.toHaveBeenCalled();
        await vi.waitFor(() => {
            expect(nativeImage.createFromBuffer).toHaveBeenCalledExactlyOnceWith(Buffer.from(bytes));
            expect(vi.mocked(TouchBar.TouchBarButton).mock.instances[0]).toMatchObject({ icon, label: "" });
        });
    });
});

describe("ipcCall: callDisplayMediaCallback", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(consumeDisplayMediaCallback).mockReset();
        (global as unknown as { mainWindow: unknown }).mainWindow = { webContents: { send } };
    });

    it("invokes the consumed callback once with the chosen video source", async () => {
        const callback = vi.fn();
        vi.mocked(consumeDisplayMediaCallback).mockReturnValue(callback);

        await callIpc("callDisplayMediaCallback", 13, [{ id: "screen:1" }]);

        expect(consumeDisplayMediaCallback).toHaveBeenCalledTimes(1);
        expect(callback).toHaveBeenCalledWith({ video: { id: "screen:1" } });
        expect(send).toHaveBeenCalledWith("ipcReply", { id: 13, reply: null });
    });

    it("is a safe no-op when a stale or duplicate IPC finds no pending callback", async () => {
        vi.mocked(consumeDisplayMediaCallback).mockReturnValue(null);

        await callIpc("callDisplayMediaCallback", 14, [{}]);

        expect(send).toHaveBeenCalledWith("ipcReply", { id: 14, reply: null });
    });
});

describe("ipcCall: spellchecker", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (global as unknown as { mainWindow: unknown }).mainWindow = { webContents: { send } };
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("turns the spellchecker on or off and remembers the choice", async () => {
        await callIpc("setSpellCheckEnabled", 17, [false]);

        expect(defaultSession.setSpellCheckerEnabled).toHaveBeenCalledExactlyOnceWith(false);
        expect(mockStore.set).toHaveBeenCalledExactlyOnceWith("spellCheckerEnabled", false);
        expect(send).toHaveBeenCalledWith("ipcReply", { id: 17, reply: undefined, error: undefined });
    });

    it("ignores a request to turn the spellchecker on or off without a boolean", async () => {
        await callIpc("setSpellCheckEnabled", 18, ["yes"]);

        expect(defaultSession.setSpellCheckerEnabled).not.toHaveBeenCalled();
        expect(mockStore.set).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
    });

    it("sets the spellchecker languages", async () => {
        await callIpc("setSpellCheckLanguages", 19, [["en-GB", "fr"]]);

        expect(defaultSession.setSpellCheckerLanguages).toHaveBeenCalledExactlyOnceWith(["en-GB", "fr"]);
        expect(send).toHaveBeenCalledWith("ipcReply", { id: 19, reply: undefined, error: undefined });
    });

    it("still replies when the spellchecker languages cannot be set", async () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        defaultSession.setSpellCheckerLanguages.mockImplementationOnce(() => {
            throw new Error("Unsupported language");
        });

        await callIpc("setSpellCheckLanguages", 20, [["xx"]]);

        expect(send).toHaveBeenCalledWith("ipcReply", { id: 20, reply: undefined, error: undefined });
    });

    it("returns the spellchecker languages", async () => {
        defaultSession.getSpellCheckerLanguages.mockReturnValue(["en-GB"]);

        await callIpc("getSpellCheckLanguages", 21, []);

        expect(send).toHaveBeenCalledWith("ipcReply", { id: 21, reply: ["en-GB"], error: undefined });
    });

    it("returns the languages the spellchecker supports", async () => {
        defaultSession.availableSpellCheckerLanguages = ["en-GB", "en-US"];

        await callIpc("getAvailableSpellCheckLanguages", 22, []);

        expect(send).toHaveBeenCalledWith("ipcReply", { id: 22, reply: ["en-GB", "en-US"], error: undefined });
    });
});

describe("ipc widget media permissions", () => {
    beforeEach(() => {
        (global as unknown as { mainWindow: unknown }).mainWindow = { webContents: { send } };
        send.mockClear();
        vi.mocked(setWidgetMediaPermission).mockClear();
    });

    it("returns the saved widget media permissions", async () => {
        await callIpc("getWidgetMediaPermissions", 30, []);

        expect(send).toHaveBeenCalledWith("ipcReply", {
            id: 30,
            reply: { [ORIGIN]: { camera: true } },
            error: undefined,
        });
    });

    it.each([
        [true, true],
        [false, false],
        [null, undefined],
    ])("sets a widget media permission to %s", async (value, expected) => {
        await callIpc("setWidgetMediaPermission", 31, [ORIGIN, "camera", value]);

        expect(setWidgetMediaPermission).toHaveBeenCalledWith(ORIGIN, "camera", expected);
        expect(send).toHaveBeenCalledWith("ipcReply", { id: 31, reply: null, error: undefined });
    });

    it.each([
        ["an invalid value", [ORIGIN, "camera", "yes"]],
        ["an origin which is not a string", [{ origin: ORIGIN }, "camera", true]],
    ])("rejects %s", async (_, args) => {
        await callIpc("setWidgetMediaPermission", 32, args);

        expect(setWidgetMediaPermission).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledWith("ipcReply", { id: 32, reply: undefined, error: "Invalid arguments" });
    });
});
