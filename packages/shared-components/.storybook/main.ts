/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { defineMain } from "@storybook/react-vite/node";
import fs from "node:fs";
import { mergeConfig, normalizePath, type Plugin } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = normalizePath(path.join(__dirname, "..", "src"));
const sharedComponentsLayer = "shared-components";

// Get a list of available languages so the language selector can display them at runtime
const languageFiles = fs.readdirSync(path.join(__dirname, "..", "src", "i18n", "strings")).map((f) => f.slice(0, -5));

const languages: Record<string, string> = {};
for (const lang of languageFiles) {
    const normalizedLanguage = lang.toLowerCase().replace("_", "-");
    const languageParts = normalizedLanguage.split("-");
    if (languageParts.length === 2 && languageParts[0] === languageParts[1]) {
        languages[languageParts[0]] = `${lang}.json`;
    } else {
        languages[normalizedLanguage] = `${lang}.json`;
    }
}

/**
 * This function is used to resolve the absolute path of a package.
 * It is needed in projects that use Yarn PnP or are set up within a monorepo.
 */
function getAbsolutePath(value: string): any {
    return path.dirname(fileURLToPath(import.meta.resolve(`${value}/package.json`)));
}

function layerSharedComponentCssModules(): Plugin {
    return {
        name: "element-web-shared-components-storybook-css-layer",
        enforce: "pre",
        transform(code, id) {
            const cssPath = normalizePath(id.split("?")[0]);
            if (!cssPath.startsWith(srcRoot) || !cssPath.endsWith(".module.css")) {
                return;
            }

            return {
                code: `@layer ${sharedComponentsLayer} {\n${code}\n}\n`,
                map: null,
            };
        },
    };
}

export default defineMain({
    stories: ["../src/**/*.stories.@(js|jsx|mjs|ts|tsx)"],
    addons: [
        getAbsolutePath("@storybook/addon-docs"),
        getAbsolutePath("@storybook/addon-designs"),
        getAbsolutePath("@storybook/addon-a11y"),
        getAbsolutePath("@storybook/addon-vitest"),
        getAbsolutePath("storybook-addon-vis"),
    ],
    framework: getAbsolutePath("@storybook/react-vite"),
    core: {
        disableTelemetry: true,
    },
    typescript: {
        reactDocgen: "react-docgen-typescript",
        reactDocgenTypescriptOptions: {
            // The default exclude is ["**/**.stories.tsx"] which prevents
            // docgen from extracting snapshot field descriptions from wrapper
            // components defined in story files.
            exclude: [],
        },
    },
    async viteFinal(config) {
        return mergeConfig(config, {
            plugins: [
                layerSharedComponentCssModules(),
                {
                    name: "language-middleware",
                    configureServer(server) {
                        server.middlewares.use((req, res, next) => {
                            if (req.url?.split("?")[0] === "/i18n/languages.json") {
                                // Dynamically generate a languages.json file based on what files are available
                                res.setHeader("Content-Type", "application/json");
                                res.end(JSON.stringify(languages));
                            } else if (req.url === "/usercontent/" || req.url === "/usercontent") {
                                // Mock usercontent endpoint used by encrypted download iframes.
                                res.end("This is where /usercontent/ is loaded.");
                            } else if (req.url?.startsWith("/i18n/")) {
                                // Serve the individual language files, which annoyingly can't be a simple
                                // static dir because the directory structure in src doesn't match what
                                // the app requests.
                                const langFile = req.url.split("/").pop();
                                res.setHeader("Content-Type", "application/json");
                                fs.createReadStream(path.join(srcRoot, `i18n/strings/${langFile}`)).pipe(res);
                            } else {
                                next();
                            }
                        });
                    },
                },
            ],
            // @matrix-org/emojibase-bindings reads process.env.MAX_EMOJI_VERSION when it loads,
            // and there is no `process` in the browser. Leave it unset, as it is for the web app.
            define: { "process.env.MAX_EMOJI_VERSION": "undefined" },
            server: {
                allowedHosts: ["localhost", ".docker.internal"],
            },
        });
    },
    refs: {
        "compound-web": {
            title: "Compound Web",
            url: "https://element-hq.github.io/compound-web/",
        },
    },
    env: (config) => ({
        ...config,
        STORYBOOK_LANGUAGES: JSON.stringify(Object.keys(languages)),
    }),
    storySorts: [{ method: "alphabetical" }],
});
