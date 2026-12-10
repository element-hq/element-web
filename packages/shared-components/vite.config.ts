/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 *
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, esmExternalRequirePlugin, type Plugin } from "vite";
import dts from "unplugin-dts/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const cssLayerOrder = "@layer compound-tokens, compound-web, shared-components, app-web;";
const sharedComponentsLayer = "shared-components";

const cssAssetFileName = "element-web-shared-components.css";

function layerCssAssets(): Plugin {
    return {
        name: "element-web-shared-components-css-layer",
        // Rename + layer-wrap the emitted CSS file. With multi-entry lib mode,
        // vite/rolldown derives CSS filenames from the unscoped package name (dropping
        // the `element-` prefix), so we rename on disk to keep the path stable for
        // consumers importing `@element-hq/web-shared-components/.../*.css`.
        writeBundle(options): void {
            const outDir = options.dir ?? fileURLToPath(import.meta.resolve("./dist"));
            const expectedPath = path.resolve(outDir, cssAssetFileName);
            const renamedFromPath = path.resolve(outDir, "web-shared-components.css");

            if (existsSync(renamedFromPath)) {
                renameSync(renamedFromPath, expectedPath);
            }

            // No CSS emitted in this build (e.g. storybook's vite build doesn't produce
            // the library CSS bundle), or already renamed and layered on a prior pass.
            if (!existsSync(expectedPath)) return;

            const source = readFileSync(expectedPath, "utf-8");
            if (source.startsWith(cssLayerOrder)) return;
            writeFileSync(expectedPath, `${cssLayerOrder}\n@layer ${sharedComponentsLayer} {\n${source}\n}\n`);
        },
    };
}

/** The `declare global` block from src/@types/i18n.d.ts, as unplugin-dts appends it to the bundled typings. */
const TRANSLATION_KEY_GLOBAL = /\n+declare global \{\s*type TranslationKey = [^}]*\}\n?/;

export default defineConfig({
    build: {
        lib: {
            // Two entries: the main bundle and a standalone `numbers` utility that callers
            // running outside the browser DOM (e.g. AudioWorkletGlobalScope) can import without
            // pulling in the rest of the package — which transitively loads dnd-kit and
            // other window/document-dependent code.
            entry: {
                "element-web-shared-components": fileURLToPath(import.meta.resolve("./src/index.ts")),
                "numbers": fileURLToPath(import.meta.resolve("./src/core/utils/numbers.ts")),
            },
            name: "Element Web Shared Components",
            // Multi-entry mode needs both formats explicit; UMD doesn't support multi-entry
            // (single global), so we ship ES + CJS and use the `.umd.cjs` extension for CJS
            // to keep the existing package.json `require` paths working.
            formats: ["es", "cjs"],
            fileName: (format, entryName) => `${entryName}.${format === "es" ? "js" : "umd.cjs"}`,
        },
        outDir: "dist",
        // In watch mode (`nx start`) consumers such as the element-web webpack dev server compile against
        // `dist/` concurrently. Emptying it on every rebuild makes the CSS/JS briefly disappear and the
        // consumer build fails with "Failed to find '@element-hq/web-shared-components/dist/...'".
        // Overwriting in place keeps the files present at all times; a plain `vite build` still starts clean.
        emptyOutDir: !process.argv.includes("--watch"),
        rolldownOptions: {
            // make sure to externalize deps that shouldn't be bundled
            // into your library
            external: [
                "@matrix-org/emojibase-bindings",
                "@vector-im/compound-design-tokens",
                "@vector-im/compound-web",
                "react-virtuoso",
                "react-resizable-panels",
                "react/jsx-runtime",
                "html-react-parser",
            ],
            plugins: [
                esmExternalRequirePlugin({
                    external: ["react", "react-dom"],
                }),
            ],
            output: {
                // Provide global variables to use in the UMD build
                // for externalized deps
                globals: {
                    "react": "react",
                    "@matrix-org/emojibase-bindings": "matrixEmojibaseBindings",
                    "@vector-im/compound-design-tokens": "compoundDesignTokens",
                    "@vector-im/compound-web": "compoundWeb",
                    "react-virtuoso": "reactVirtuoso",
                    "react-resizable-panels": "reactResizablePanels",
                },
            },
        },
    },
    plugins: [
        react(),
        layerCssAssets(),
        dts({
            bundleTypes: {
                // shared-types is a private workspace package, so inline its types rather than
                // leaving an import that consumers cannot resolve.
                bundledPackages: ["shared-types"],
                invokeOptions: {
                    localBuild: !!process.env.CI,
                    // oxlint-disable-next-line unicorn/prefer-module
                    typescriptCompilerFolder: path.resolve(require.resolve("@typescript/old"), "../.."),
                },
            },
            include: ["src/**/*.{ts,tsx}"],
            exclude: [
                "src/**/*.test.{ts,tsx}",
                "src/**/*.stories.{ts,tsx}",
                // Test helpers, including their vitest module augmentations, are not part of the package.
                "src/test/**",
            ],
            copyDtsFiles: false,
            // Our global TranslationKey is internal: the published typings reference TranslationKey as a free
            // global that each consumer declares. src/@types/i18n.d.ts has to stay in the build so the types
            // check, but since unplugin-dts 1.1 its `declare global` block gets appended to the bundle without
            // its imports, which breaks consumers' type checks. Remove it from the written files.
            beforeWriteFile: (_filePath, content) => ({
                content: content.replace(TRANSLATION_KEY_GLOBAL, "\n"),
            }),
        }),
    ],
});
