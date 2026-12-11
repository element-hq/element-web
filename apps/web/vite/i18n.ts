/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { merge } from "lodash";
import { type Translations } from "matrix-web-i18n";
import type { Plugin, ResolvedConfig } from "vite";

/** Options for {@link i18n}. */
interface Options {
    // Path to the strings for the application, will be used to deduce what languages are supported
    stringsPath: string;
    // Additional paths to strings which will be merged into the application's own strings for supported languages
    additionalStringsPaths?: string[];
}

async function exists(path: string): Promise<boolean> {
    try {
        await fs.access(path);
        return true;
    } catch {
        return false;
    }
}

/**
 * Writes the translations of each language to `i18n/<lang>.<hash>.json`, merging in those of the
 * additional strings paths, and lists them in `i18n/languages.json`.
 */
export function i18n(options: Options): Plugin {
    let config: ResolvedConfig;
    // The generated files, by path from the output directory, while the dev server has them
    let devFiles: Promise<Map<string, string>> | undefined;

    const stringsPaths = (): string[] =>
        [options.stringsPath, ...(options.additionalStringsPaths ?? [])].map((p) => path.resolve(config.root, p));

    async function generate(): Promise<Map<string, string>> {
        const paths = stringsPaths();
        for (const p of paths) {
            if (!(await exists(p))) {
                throw new Error(`i18n: strings path not found: ${p}`);
            }
        }

        const files = new Map<string, string>();

        const primaryPath = paths[0];
        const includeLangs = [...new Set(await fs.readdir(primaryPath))]
            .filter((fn) => fn.endsWith(".json"))
            .map((f) => f.slice(0, -5));

        const langFileMap: Record<string, string> = {};

        for (const lang of includeLangs) {
            let translations: Translations = {};
            for (const p of paths) {
                const f = path.join(p, lang + ".json");

                if (await exists(f)) {
                    try {
                        const content = await fs.readFile(f, "utf-8");
                        translations = merge(translations, JSON.parse(content));
                    } catch (e) {
                        throw new Error(`i18n: Failed to read or parse ${f}: ${e}`);
                    }
                }
            }

            const json = JSON.stringify(translations, null, 4);
            const digest = createHash("sha256").update(json).digest("hex").slice(0, 7);
            const filename = `${lang}.${digest}.json`;

            files.set(`i18n/${filename}`, json);
            langFileMap[lang] = filename;
        }

        // Generate languages.json
        const languages: Record<string, string> = {};
        includeLangs.forEach((lang) => {
            const normalizedLanguage = lang.toLowerCase().replace("_", "-");
            const languageParts = normalizedLanguage.split("-");
            if (languageParts.length == 2 && languageParts[0] == languageParts[1]) {
                languages[languageParts[0]] = langFileMap[lang];
            } else {
                languages[normalizedLanguage] = langFileMap[lang];
            }
        });

        files.set("i18n/languages.json", JSON.stringify(languages, null, 4));
        return files;
    }

    return {
        name: "element-web:i18n",

        configResolved(resolvedConfig) {
            config = resolvedConfig;
        },

        configureServer(server) {
            const paths = stringsPaths();
            server.watcher.add(paths);
            server.watcher.on("all", (_, file) => {
                if (paths.some((p) => file.startsWith(p + path.sep))) devFiles = undefined;
            });

            server.middlewares.use(async (req, res, next) => {
                const requestPath = new URL(req.url!, "http://localhost").pathname.slice(1);
                if (!requestPath.startsWith("i18n/")) return next();

                try {
                    devFiles ??= generate();
                    const json = (await devFiles).get(requestPath);
                    if (json === undefined) return next();
                    res.setHeader("Content-Type", "application/json");
                    res.end(json);
                } catch (e) {
                    devFiles = undefined;
                    next(e);
                }
            });
        },

        async generateBundle() {
            for (const p of stringsPaths()) {
                this.addWatchFile(p);
            }
            for (const [fileName, source] of await generate()) {
                this.emitFile({ type: "asset", fileName, source });
            }
        },
    };
}
