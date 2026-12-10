/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const init = vi.hoisted(() => ({
    rageshakePromise: Promise.resolve(),
    setupLogStorage: vi.fn().mockResolvedValue(undefined),
    preparePlatform: vi.fn(),
    loadConfig: vi.fn().mockResolvedValue(undefined),
    loadLanguage: vi.fn().mockResolvedValue(undefined),
    loadTheme: vi.fn().mockResolvedValue(undefined),
    loadApp: vi.fn().mockResolvedValue(undefined),
    loadPlugins: vi.fn().mockResolvedValue(undefined),
    showError: vi.fn().mockResolvedValue(undefined),
    showIncompatibleBrowser: vi.fn().mockResolvedValue(undefined),
    _t: vi.fn((key: string) => key),
    extractErrorMessageFromError: vi.fn(),
}));
vi.mock("./init", () => init);
vi.mock("./preloadCrypto", () => ({ preloadCryptoIfLoggedIn: vi.fn() }));
// Pass every browser feature check, including the ones index.ts adds itself, so that start() runs to completion.
vi.mock("./modernizr.cjs", () => {
    const modernizr: Record<string, unknown> = {};
    modernizr.addTest = (feature: string): void => {
        modernizr[feature] = true;
    };
    window.Modernizr = modernizr as unknown as ModernizrStatic;
    return {};
});

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const IPOD = "Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

/** Load the entrypoint afresh, which starts the app, as a browser with the given user agent. */
async function startAs(userAgent: string): Promise<void> {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
    vi.resetModules();
    await import("./index");
}

describe("index", () => {
    beforeEach(() => {
        window.history.replaceState(null, "", "/");
    });

    afterEach(() => {
        sessionStorage.clear();
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    it.each([
        ["iPhone", IPHONE],
        ["iPad", IPAD],
        ["iPod", IPOD],
        ["Android", ANDROID],
    ])("sends %s users to the mobile guide instead of loading the app", async (_, userAgent) => {
        await startAs(userAgent);

        await vi.waitFor(() => expect(window.location.href).toBe("http://localhost/mobile_guide/"));
        expect(init.preparePlatform).not.toHaveBeenCalled();
        expect(init.loadApp).not.toHaveBeenCalled();
    });

    it("loads the app for desktop browsers", async () => {
        await startAs(DESKTOP);

        await vi.waitFor(() => expect(init.loadApp).toHaveBeenCalled());
        expect(window.location.href).toBe("http://localhost/");
    });

    it("loads the app on mobile once the user has chosen to skip the mobile guide", async () => {
        sessionStorage.setItem("skip_mobile_redirect", "true");

        await startAs(IPHONE);

        await vi.waitFor(() => expect(init.loadApp).toHaveBeenCalled());
        expect(window.location.href).toBe("http://localhost/");
    });

    it("loads the app on mobile when following a deep link", async () => {
        window.history.replaceState(null, "", "/#/room/!room:server");

        await startAs(IPHONE);

        await vi.waitFor(() => expect(init.loadApp).toHaveBeenCalled());
        expect(window.location.href).toBe("http://localhost/#/room/!room:server");
    });
});
