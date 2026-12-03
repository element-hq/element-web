/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type ElectronApplication } from "@playwright/test";

import { test, expect } from "../../element-desktop-test.js";

interface FetchResult {
    status?: number;
    contentType?: string | null;
    byteLength?: number;
    error?: string;
}

/**
 * Fetches a URL from the main process, which goes through the `vector` protocol like the renderer does,
 * but without the renderer's CORS checks getting in the way of testing other hosts.
 */
async function fetchFromMain(app: ElectronApplication, url: string, headers?: Record<string, string>) {
    return app.evaluate<FetchResult, [string, Record<string, string> | undefined]>(
        async ({ net }, [url, headers]) => {
            try {
                const response = await net.fetch(url, { headers });
                const body = await response.arrayBuffer();
                return {
                    status: response.status,
                    contentType: response.headers.get("Content-Type"),
                    byteLength: body.byteLength,
                };
            } catch (e) {
                return { error: e instanceof Error ? e.message : JSON.stringify(e) };
            }
        },
        [url, headers],
    );
}

test.describe("vector protocol", () => {
    test.slow();

    test.beforeEach(async ({ page }) => {
        await page.locator("#matrixchat").waitFor();
    });

    test("should serve index.html for the webapp root", async ({ app }) => {
        const result = await fetchFromMain(app, "vector://vector/webapp/");
        expect(result.status).toBe(200);
        expect(result.contentType).toContain("text/html");
    });

    test("should support range requests for media", async ({ app }) => {
        const result = await fetchFromMain(app, "vector://vector/webapp/media/ring.mp3", { Range: "bytes=0-9" });
        expect(result.status).toBe(206);
        expect(result.contentType).toBe("audio/mpeg");
        expect(result.byteLength).toBe(10);
    });

    for (const url of [
        // Outside the webapp route
        "vector://vector/package.json",
        // Other hosts
        "vector://other/webapp/index.html",
        // Missing files
        "vector://vector/webapp/does-not-exist.html",
        // Escaping the webapp directory with encoded separators
        "vector://vector/webapp/..%2fpackage.json",
        "vector://vector/webapp/%2e%2e%2fpackage.json",
        "vector://vector/webapp/..%5cpackage.json",
    ]) {
        test(`should not serve ${url}`, async ({ app }) => {
            const result = await fetchFromMain(app, url);
            expect(result.error).toContain("ERR_FILE_NOT_FOUND");
        });
    }
});
