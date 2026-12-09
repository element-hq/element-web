/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Plugin, ResolvedConfig } from "vite";

/** The directory the build writes its bundles to, before {@link bundleHash} renames it. */
export const BUNDLE_DIR_PLACEHOLDER = "bundles/_build_";

/**
 * Names the bundles directory after a hash of its contents, as `bundles/<hash>/`.
 *
 * Once a user loads one version of the app, they need to keep being served assets for that version.
 * Hosting servers can collect the bundles of several versions into one directory, and continue to
 * serve them after a new version is deployed: see `scripts/deploy.py`.
 *
 * The build writes the bundles to {@link BUNDLE_DIR_PLACEHOLDER}, as their names have to be known
 * before their contents are. Once everything has been written, this hashes the directory, renames it,
 * and updates the pages that refer to it. Files inside the directory refer to each other, and to
 * assets outside it, by relative paths, so they need no changes.
 */
export function bundleHash(): Plugin {
    let config: ResolvedConfig;

    async function listFiles(dir: string): Promise<string[]> {
        const entries = await fs.readdir(dir, { recursive: true, withFileTypes: true });
        return entries
            .filter((entry) => entry.isFile())
            .map((entry) => path.join(entry.parentPath, entry.name))
            .sort();
    }

    return {
        name: "element-web:bundle-hash",
        apply: "build",

        configResolved(resolvedConfig) {
            config = resolvedConfig;
        },

        closeBundle: {
            order: "post",
            sequential: true,
            async handler() {
                const outDir = path.resolve(config.root, config.build.outDir);
                const placeholderDir = path.join(outDir, BUNDLE_DIR_PLACEHOLDER);
                const bundleFiles = await listFiles(placeholderDir).catch(() => undefined);
                // Nothing to do if the build failed before writing anything
                if (!bundleFiles) return;

                const hash = createHash("sha256");
                for (const file of bundleFiles) {
                    hash.update(path.relative(placeholderDir, file));
                    hash.update(await fs.readFile(file));
                }
                const bundleDir = path.join(outDir, "bundles", hash.digest("hex").slice(0, 20));

                await fs.rm(bundleDir, { recursive: true, force: true });
                await fs.rename(placeholderDir, bundleDir);

                const bundlePath = path.relative(outDir, bundleDir);
                for (const file of await listFiles(outDir)) {
                    if (!file.endsWith(".html") || file.startsWith(bundleDir + path.sep)) continue;
                    const html = await fs.readFile(file, "utf-8");
                    if (html.includes(BUNDLE_DIR_PLACEHOLDER)) {
                        await fs.writeFile(file, html.replaceAll(BUNDLE_DIR_PLACEHOLDER, bundlePath));
                    }
                }
            },
        },
    };
}
