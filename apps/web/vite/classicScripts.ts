/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fs from "node:fs/promises";
import path from "node:path";
import mime from "mime";
import { build, type InlineConfig, type Plugin, type ResolvedConfig, type Rolldown } from "vite";

/** A script to build on its own, as a single classic (non-module) script. */
interface ClassicScript {
    /** The script's entry point, relative to the project root. */
    entry: string;
    /** Where to write the script, relative to the output directory. */
    fileName: string;
    /** The name of the stylesheet built from the CSS the script imports, if any, without extension. */
    cssName?: string;
    /** A page to load the script and its stylesheet from. */
    page?: {
        /** The page's template, relative to the project root. */
        template: string;
        /** Where to write the page, relative to the output directory. */
        fileName: string;
    };
}

/** Options for {@link classicScripts}. */
interface Options {
    scripts: ClassicScript[];
    /**
     * The config to build the scripts with, on top of the defaults and those below. Its plugins should
     * be fresh instances, rather than those of the main build.
     */
    config: (command: "build" | "serve") => InlineConfig;
    /**
     * The JSON file `build.license` writes for the main build, relative to the output directory. The
     * licences of what the scripts bundle are added to it.
     */
    licenseFileName: string;
}

/** A package in the licence list `build.license` writes as JSON. */
interface LicenseEntry {
    name: string;
    version: string;
    identifier?: string;
    text?: string;
}

/**
 * Builds scripts which cannot be ES modules, or load other chunks, as single classic scripts:
 *
 * - The service worker, which `WebPlatform` registers as a classic script at a fixed path.
 * - The usercontent pages, which run in sandboxed iframes with an opaque origin: module scripts are
 *   fetched with CORS, which the server hosting Element need not allow.
 *
 * The production build writes them alongside its own output. The dev server builds each one when it is
 * first requested, and again after any file changes.
 */
export function classicScripts(options: Options): Plugin {
    let config: ResolvedConfig;
    // The built files of each script in the dev server, by path from the output directory
    const devBuilds = new Map<ClassicScript, Promise<Map<string, string | Uint8Array>>>();

    // The licences of what the scripts bundle, gathered by the production build
    const scriptLicenses: LicenseEntry[] = [];

    async function buildScript(
        script: ClassicScript,
        command: "build" | "serve",
    ): Promise<Map<string, string | Uint8Array>> {
        const baseConfig = options.config(command);
        const result = await build({
            ...baseConfig,
            configFile: false,
            envDir: false,
            root: config.root,
            base: "./",
            mode: config.mode,
            publicDir: false,
            logLevel: "warn",
            build: {
                ...baseConfig.build,
                outDir: config.build.outDir,
                emptyOutDir: false,
                copyPublicDir: false,
                // The production build writes the files itself; the dev server serves them from memory
                write: command === "build",
                sourcemap: command === "build" ? true : "inline",
                license: command === "build" && { fileName: `${script.fileName}.licenses.json` },
                rolldownOptions: {
                    ...baseConfig.build?.rolldownOptions,
                    onwarn(warning, defaultHandler) {
                        // pdf.js reads `import.meta.url` on a path only taken under Node, which these scripts never run in
                        if (warning.code === "EMPTY_IMPORT_META") return;
                        defaultHandler(warning);
                    },
                },
                lib: {
                    entry: path.resolve(config.root, script.entry),
                    formats: ["iife"],
                    // Only used for exports, which these scripts have none of
                    name: "ElementClassicScript",
                    fileName: () => script.fileName,
                    cssFileName: script.cssName,
                },
            },
        });

        const outputs = (Array.isArray(result) ? result : [result as Rolldown.RolldownOutput]).flatMap((r) => r.output);
        const files = new Map<string, string | Uint8Array>();
        for (const output of outputs) {
            if (output.type === "asset" && output.fileName === `${script.fileName}.licenses.json`) {
                // Merged into the main build's list instead; see below
                scriptLicenses.push(...JSON.parse(output.source.toString()));
                await fs.rm(path.resolve(config.root, config.build.outDir, output.fileName), { force: true });
                continue;
            }
            files.set(output.fileName, output.type === "chunk" ? output.code : output.source);
        }

        if (script.page) {
            const pageDir = path.posix.dirname(script.page.fileName);
            const tags = outputs.map((output) => {
                const href = path.posix.relative(pageDir, output.fileName);
                if (output.fileName === script.fileName) return `<script defer src="${href}"></script>`;
                if (output.fileName.endsWith(".css")) return `<link rel="stylesheet" href="${href}">`;
            });
            const template = await fs.readFile(path.resolve(config.root, script.page.template), "utf-8");
            const html = template.replace("</head>", `${tags.filter(Boolean).join("\n")}\n</head>`);
            files.set(script.page.fileName, html);
        }

        return files;
    }

    return {
        name: "element-web:classic-scripts",

        configResolved(resolvedConfig) {
            config = resolvedConfig;
        },

        configureServer(server) {
            // Rebuild on next request after any change; nothing tracks which files each script uses
            server.watcher.on("all", () => devBuilds.clear());

            server.middlewares.use(async (req, res, next) => {
                let requestPath = decodeURIComponent(new URL(req.url!, "http://localhost").pathname).slice(1);
                if (requestPath === "" || requestPath.endsWith("/")) requestPath += "index.html";

                try {
                    for (const script of options.scripts) {
                        // Only start a build for the files we know the name of up front; the page's
                        // stylesheet and assets are requested after it.
                        const isKnownFile = requestPath === script.fileName || requestPath === script.page?.fileName;
                        if (!isKnownFile && !devBuilds.has(script)) continue;

                        let files = devBuilds.get(script);
                        if (!files) {
                            files = buildScript(script, "serve");
                            devBuilds.set(script, files);
                            files.catch(() => devBuilds.delete(script));
                        }

                        const file = (await files).get(requestPath);
                        if (file === undefined) continue;
                        res.setHeader("Content-Type", mime.getType(requestPath) ?? "application/octet-stream");
                        res.end(file);
                        return;
                    }
                    next();
                } catch (e) {
                    next(e);
                }
            });
        },

        // Before `bundleHash` moves the bundles directory, as the scripts may be written into it
        writeBundle: {
            sequential: true,
            async handler() {
                const outDir = path.resolve(config.root, config.build.outDir);
                for (const script of options.scripts) {
                    const files = await buildScript(script, "build");
                    if (script.page) {
                        const pagePath = path.join(outDir, script.page.fileName);
                        await fs.mkdir(path.dirname(pagePath), { recursive: true });
                        await fs.writeFile(pagePath, files.get(script.page.fileName)!);
                    }
                }

                // Add the licences of what the scripts bundle to the main build's list, sorted as Vite sorts it
                const licensePath = path.join(outDir, options.licenseFileName);
                const licenses = new Map<string, LicenseEntry>();
                for (const entry of [...JSON.parse(await fs.readFile(licensePath, "utf-8")), ...scriptLicenses]) {
                    licenses.set(`${entry.name}@${entry.version}`, entry);
                }
                const sorted = [...licenses].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, entry]) => entry);
                await fs.writeFile(licensePath, JSON.stringify(sorted, null, 2));
            },
        },
    };
}
