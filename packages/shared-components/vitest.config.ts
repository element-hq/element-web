/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { defineConfig } from "vitest/config";
import type { BrowserCommand } from "vitest/node";
import { fileURLToPath } from "node:url";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { storybookVis } from "storybook-addon-vis/vitest-plugin";
import { playwright, type PlaywrightProviderOptions } from "@vitest/browser-playwright";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import react from "@vitejs/plugin-react";
import path from "node:path";

import rootConfig from "../../vitest.config";

const viewport = { width: 960, height: 720 };

const commonContextOptions: PlaywrightProviderOptions["contextOptions"] = {
    reducedMotion: "reduce",
    // Force consistent font rendering
    colorScheme: "light",
    // Disable font smoothing for consistent rendering
    deviceScaleFactor: 1,
    viewport,
};

const commonLaunchOptions = {
    // Options to try to make font rendering more consistent
    args: ["--font-render-hinting=none", "--disable-font-subpixel-positioning", "--disable-lcd-text"],
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Move the real pointer to the bottom-right corner of the page, outside the test iframe,
 * so that nothing a test renders is hovered unless the test hovers it itself.
 */
const parkPointer: BrowserCommand = async ({ page }) => {
    const size = page.viewportSize();
    if (size) await page.mouse.move(size.width - 1, size.height - 1);
};

export default defineConfig({
    test: {
        coverage: {
            exclude: ["src/**/*.stories.tsx"],
            provider: "v8",
            include: ["src/**/*.{ts,tsx}"],
            reporter: [["lcov", { projectRoot: "../../" }]],
        },
        reporters: rootConfig.test?.reporters,
        onConsoleLog(log: string): boolean | void {
            // Suppress the i18n language-loading log; it fires on every
            // setLanguage() call in setup and adds noise to test output.
            if (log.startsWith("Loading language from")) return false;
        },
        environment: "node",
        pool: "threads",
        globals: false,
        projects: [
            {
                extends: true,
                plugins: [
                    // The plugin will run tests for the stories defined in your Storybook config
                    // See options at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon#storybooktest
                    storybookTest({
                        configDir: path.resolve(__dirname, "./.storybook"),
                        storybookScript: "storybook --ci",
                        tags: {
                            exclude: ["skip-test"],
                        },
                    }),
                    storybookVis({
                        // 3px of difference allowed before marking as failed
                        failureThreshold: 3,
                        // When running in CI=1 mode, set the platform to `linux` as that is the platform where the browser-in-docker is running
                        snapshotRootDir: ({ ci, platform }) => `__vis__/${ci ? "linux" : platform}`,
                    }),
                ],
                test: {
                    name: "storybook",
                    browser: {
                        enabled: true,
                        headless: true,
                        provider: playwright({
                            contextOptions: commonContextOptions,
                            launchOptions: commonLaunchOptions,
                            connectOptions: process.env.PW_TEST_CONNECT_WS_ENDPOINT
                                ? {
                                      wsEndpoint: process.env.PW_TEST_CONNECT_WS_ENDPOINT,
                                      exposeNetwork: "<loopback>",
                                  }
                                : undefined,
                        }),
                        instances: [{ browser: "chromium" }],
                        viewport,
                    },
                    // Storybook's Vitest addon turns off the browser API's write and exec operations unless
                    // they are set here. vis needs write to save screenshots, and the CDP pointer reset in
                    // vitest.setup.ts needs both.
                    api: { allowWrite: true, allowExec: true },
                    setupFiles: [".storybook/vitest.setup.ts"],
                },
            },
            {
                extends: true,
                // as any is workaround for https://github.com/davidmyersdev/vite-plugin-node-polyfills/issues/150
                plugins: [nodePolyfills({ include: ["util"], globals: { global: false } }) as any],
                test: {
                    name: "unit",
                    browser: {
                        enabled: true,
                        headless: true,
                        provider: playwright({
                            // These tests don't actually take screenshots (at least at time of writing)
                            // but let's pass these options everywhere for consistency
                            contextOptions: commonContextOptions,
                            launchOptions: commonLaunchOptions,
                        }),
                        instances: [{ browser: "chromium" }],
                        commands: { parkPointer },
                    },
                    setupFiles: ["src/test/setupTests.ts"],
                },
                css: {
                    modules: {
                        // Stabilise snapshots while keeping names distinct across CSS modules.
                        generateScopedName: "[name]_[local]",
                    },
                },
            },
        ],
    },
    optimizeDeps: {
        include: [
            "vite-plugin-node-polyfills/shims/buffer",
            "vite-plugin-node-polyfills/shims/process",
            "@vector-im/compound-design-tokens/assets/web/icons",
            "storybook/preview-api",
            // The room-list view pulls in a heavy dnd-kit + react-virtuoso graph. If these are left to
            // runtime discovery, the browser-mode dep optimizer can re-bundle mid-run and reload the page,
            // which fails the in-flight setupTests.ts import for the room-list unit suites. Pre-bundle the
            // whole graph up front so the optimizer never needs to re-run while tests are loading.
            "@dnd-kit/abstract",
            "@dnd-kit/abstract/modifiers",
            "@dnd-kit/dom",
            "@dnd-kit/react",
            "react-virtuoso",
        ],
    },
    resolve: {
        alias: {
            "@test-utils": fileURLToPath(import.meta.resolve("./src/test/utils/index.tsx")),
        },
    },
    plugins: [react()],
});
