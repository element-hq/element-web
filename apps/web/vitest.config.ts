/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { fileURLToPath } from "node:url";
import { defineProject } from "vitest/config";
import svgr from "vite-plugin-svgr";
import { playwright } from "@vitest/browser-playwright";
import { env, platform } from "node:process";

import rootConfig from "../../vitest.config.ts";
import { getMinimumBrowserVersions } from "./supportedBrowsers.ts";

/**
 * In the real build, webpack's file-loader turns the opus-recorder worker scripts into URLs
 * (see webpack.config.ts). Do the same here rather than letting Vitest execute them: they are
 * Emscripten builds which, when run under Node, add `process.on("uncaughtException")` and
 * `process.on("unhandledRejection")` handlers that rethrow. Vitest then assumes those errors are
 * handled by user code and stops reporting them, so the worker crashes with no test attribution
 * and no GitHub annotation.
 */
const opusWorkerAsUrl = {
    name: "opus-worker-as-url",
    enforce: "pre" as const,
    resolveId(source: string) {
        const match = /^opus-recorder\/dist\/((?:encoder|decoder|wave)Worker\.min\.js)$/.exec(source);
        if (match) return `\0opus-worker-url:${match[1]}`;
    },
    load(id: string) {
        if (id.startsWith("\0opus-worker-url:")) {
            return `export default ${JSON.stringify(id.slice("\0opus-worker-url:".length))};`;
        }
    },
};

function resolve(specifier: string): string {
    return fileURLToPath(import.meta.resolve(specifier));
}

// Tests that need a real browser rather than the happy-dom environment used by
// `vitest.config.ts` — currently those which rasterise to a <canvas> and assert
// on the pixels, which needs a real 2D context and real font metrics.

// Screenshot baselines only mean anything where the rendering is pinned: the
// generic `sans-serif` the badges use resolves to a different typeface on each
// OS, so a macOS baseline would never match CI. We therefore only commit linux
// baselines, and only assert against them when running somewhere that renders
// the same way — CI, or the pinned container that `playwright-screenshots`
// starts (it sets PW_TEST_CONNECT_WS_ENDPOINT). Everywhere else the screenshot
// assertions skip; the rest of the suite still runs.
const wsEndpoint = env["PW_TEST_CONNECT_WS_ENDPOINT"];
const canCompareScreenshots = Boolean(wsEndpoint || env["CI"]);
const browserPlatform = canCompareScreenshots ? "linux" : platform;

export default defineProject({
    // Matches the DefinePlugin values in webpack.config.ts
    define: {
        __MINIMUM_BROWSER_VERSIONS__: JSON.stringify(getMinimumBrowserVersions()),
    },
    resolve: {
        alias: [
            { find: "test-utils-rtl", replacement: resolve("./src/test/test-utils/vitest-matrix-react") },
            { find: "test-utils", replacement: resolve("./src/test/test-utils") },
            // Stub out workers as they do not play well under test
            {
                find: /.*workers\/(.+)Factory/,
                replacement: resolve("./__mocks__/workerFactoryMock.js"),
            },
            {
                find: /.*waveWorker\.min\.js$/,
                replacement: resolve("./__mocks__/empty.js"),
            },
            {
                find: /.*decoderWorker\.min\.js$/,
                replacement: resolve("./__mocks__/empty.js"),
            },
            {
                find: /.*decoderWorker\.min\.wasm$/,
                replacement: resolve("./__mocks__/empty.js"),
            },
            // Stub this out as we lack AudioWorkletProcessor in the test env
            {
                find: "./recorderWorkletFactory",
                replacement: resolve("./__mocks__/empty.js"),
            },
            // Stub out legacy modules so we don't need to build them first
            {
                find: "../modules.js",
                replacement: resolve("./__mocks__/empty.js"),
            },
        ],
    },
    test: {
        coverage: {
            exclude: ["src/**/*.stories.tsx"],
            provider: "v8",
            include: ["src/**/*.{ts,tsx}"],
            reporter: [["lcov", { projectRoot: "../../" }]],
        },
        reporters: rootConfig.test?.reporters,
        globals: false,
        environment: "node",
        pool: "threads",
        server: {
            deps: {
                // Vitest hands ES modules under node_modules to Node's own loader, which rejects directory
                // imports like `matrix-js-sdk/lib/matrixrtc`. Processing the component through Vite instead
                // resolves these imports to the directory's index file.
                // TODO: We should be able to remove this once https://github.com/element-hq/element-call/blob/main/src/UrlConfiguration.ts#L20-L25 has been corrected.
                inline: [/@element-hq\/element-call-component/],
            },
        },
        projects: [
            {
                extends: true,
                test: {
                    name: "unit",
                    include: ["src/**/*.test.{ts,tsx}"],
                    setupFiles: [
                        // First, so that it is in place before anything else is loaded
                        "src/test/setupProcessErrorHandlers.ts",
                        "src/test/setupJsdomPolyfills.ts",
                        // Before setupTests, so that its afterEach runs last: a failing afterEach skips the rest
                        "src/test/setupLeakDetection.ts",
                        "src/test/setupTests.ts",
                    ],
                    environmentOptions: {
                        happyDOM: {
                            url: "http://localhost/",
                            settings: {
                                navigation: {
                                    // Nothing is served at these URLs under test; an iframe's `src` is just an attribute.
                                    disableChildFrameNavigation: true,
                                },
                            },
                        },
                        jsdom: {
                            url: "http://localhost/",
                        },
                    },
                    snapshotSerializers: [
                        resolve("./src/test/react-use-id-serializer.ts"),
                        resolve("./src/test/css-module-class-serializer.ts"),
                    ],
                },
                plugins: [
                    opusWorkerAsUrl,
                    svgr({
                        svgrOptions: {
                            ref: true,
                            svgProps: { "role": "presentation", "aria-hidden": "true" },
                            expandProps: "end",
                        },
                    }),
                ],
            },
            {
                extends: true,
                test: {
                    name: "browser",
                    include: ["src/**/*.test.browser.{ts,tsx}"],
                    browser: {
                        enabled: true,
                        headless: true,
                        viewport: { width: 960, height: 720 },
                        provider: playwright({
                            contextOptions: {
                                reducedMotion: "reduce",
                                colorScheme: "light",
                                deviceScaleFactor: 1,
                                viewport: { width: 960, height: 720 },
                            },
                            launchOptions: {
                                // Force consistent font rendering, as per packages/shared-components
                                args: [
                                    "--font-render-hinting=none",
                                    "--disable-font-subpixel-positioning",
                                    "--disable-lcd-text",
                                ],
                            },
                            connectOptions: wsEndpoint ? { wsEndpoint, exposeNetwork: "<loopback>" } : undefined,
                        }),
                        instances: [{ browser: "chromium" }],
                        expect: {
                            toMatchScreenshot: {
                                comparatorName: "pixelmatch",
                                comparatorOptions: {
                                    // Enough to absorb sub-pixel antialiasing noise, but far less
                                    // than a clipped or misplaced glyph moves.
                                    allowedMismatchedPixelRatio: 0.02,
                                },
                                // Baselines are grouped by platform, and only the linux ones are
                                // committed — see apps/web/.gitignore.
                                resolveScreenshotPath: ({
                                    root,
                                    testFileDirectory,
                                    screenshotDirectory,
                                    testFileName,
                                    arg,
                                    ext,
                                    browserName,
                                }) =>
                                    `${root}/${testFileDirectory}/${screenshotDirectory}/${browserPlatform}/${testFileName}/${arg}-${browserName}${ext}`,
                            },
                        },
                    },
                    provide: { canCompareScreenshots },
                },
            },
        ],
    },
});
