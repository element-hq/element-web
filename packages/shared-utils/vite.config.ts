/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import dts from "unplugin-dts/vite";

import packageJson from "./package.json" with { type: "json" };

// Leave dependencies for the consumer to resolve, so a consumer which also uses them directly
// (e.g. Element Web and sanitize-html) bundles a single copy rather than one per package.
const dependencies = Object.keys(packageJson.dependencies ?? {});

export default defineConfig({
    build: {
        lib: {
            entry: fileURLToPath(import.meta.resolve("./src/index.ts")),
            name: "element-web-shared-utils",
            fileName: "element-web-shared-utils",
        },
        outDir: "lib",
        target: "esnext",
        sourcemap: true,
        rolldownOptions: {
            external: (id) => dependencies.some((dep) => id === dep || id.startsWith(`${dep}/`)),
            output: {
                // Globals for the externalised dependencies in the UMD build
                globals: {
                    "sanitize-html": "sanitizeHtml",
                },
            },
        },
    },
    plugins: [
        dts({
            bundleTypes: {
                invokeOptions: {
                    localBuild: !!process.env.CI,
                    // oxlint-disable-next-line unicorn/prefer-module
                    typescriptCompilerFolder: path.resolve(require.resolve("@typescript/old"), "../.."),
                },
            },
            include: ["src/**/*.ts"],
            exclude: ["src/**/*.test.ts"],
            copyDtsFiles: false,
        }),
    ],
    define: {
        // Use production mode for the build as it is tested against production builds of Element Web.
        process: { env: { NODE_ENV: "production" } },
    },
});
