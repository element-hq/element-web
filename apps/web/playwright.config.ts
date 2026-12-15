/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    defineConfig,
    devices,
    type Project,
    type PlaywrightTestOptions,
    type PlaywrightWorkerOptions,
} from "@playwright/test";

import { type WorkerOptions } from "./playwright/services";

const baseURL = process.env["BASE_URL"] ?? "http://localhost:8080";

const chromeProject: Project<PlaywrightTestOptions, WorkerOptions & PlaywrightWorkerOptions>["use"] = {
    ...devices["Desktop Chrome"],
    channel: "chromium",
    permissions: ["clipboard-write", "clipboard-read", "microphone", "camera"],
    launchOptions: {
        args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--mute-audio"],
    },
    connectOptions: process.env.PW_TEST_CONNECT_WS_ENDPOINT
        ? {
              wsEndpoint: process.env.PW_TEST_CONNECT_WS_ENDPOINT,
              exposeNetwork: "<loopback>",
          }
        : undefined,
};

export default defineConfig<{}, WorkerOptions>({
    projects: [
        {
            name: "Chrome",
            use: {
                ...chromeProject,
            },
        },
        {
            name: "Firefox",
            use: {
                ...devices["Desktop Firefox"],
                // Playwright cannot grant Firefox the microphone or camera as `permissions` (it fails the whole
                // context with "Unknown permission"), so allow them, and use fake devices, through preferences.
                launchOptions: {
                    firefoxUserPrefs: {
                        "permissions.default.microphone": 1,
                        "permissions.default.camera": 1,
                        "media.navigator.streams.fake": true,
                    },
                },
            },
            ignoreSnapshots: true,
        },
        {
            name: "WebKit",
            use: {
                ...devices["Desktop Safari"],
                permissions: ["clipboard-read", "microphone", "camera"],
                // In WebKit, Playwright cannot see the requests of a page which a service worker controls: neither
                // `page.route` nor `context.route` is called for them (checked with Playwright 1.66). That breaks
                // every mocked request, and `config.json` after a reload, so service workers stay blocked here.
                // A test which needs the service worker for authenticated media, and mocks nothing, can opt back
                // in with `test.use({ serviceWorkers: "allow" })`.
                // https://playwright.dev/docs/network#missing-network-events-and-service-workers
                serviceWorkers: "block",
            },
            ignoreSnapshots: true,
        },
    ],
    use: {
        viewport: { width: 1280, height: 720 },
        ignoreHTTPSErrors: true,
        video: "on-first-retry",
        baseURL,
        trace: "on-first-retry",
    },
    webServer: {
        command: process.env.CI ? "pnpm exec serve -p 8080 -L -u ./webapp" : "nx --outputStyle stream start",
        url: `${baseURL}/config.json`,
        reuseExistingServer: true,
        timeout: (process.env.CI ? 30 : 120) * 1000,
        stdout: "pipe",
    },
    testDir: "playwright/e2e",
    outputDir: "playwright/test-results",
    workers: 1,
    retries: process.env.CI ? 2 : 0,
    retryStrategy: "isolated",
    // maxFailures: process.env.CI ? 10 : undefined,
    reporter: process.env.CI ? [["blob"], ["github"]] : [["html", { outputFolder: "playwright/html-report" }]],
    snapshotDir: "playwright/snapshots",
    // When running the browser in docker, set the platform to `linux` as that is the platform where the browser is running
    snapshotPathTemplate: `{snapshotDir}/{testFilePath}/{arg}-${process.env.PW_TEST_CONNECT_WS_ENDPOINT ? "linux" : "{platform}"}{ext}`,
    forbidOnly: !!process.env.CI,
});
