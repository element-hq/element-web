/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createHash } from "node:crypto";
import path from "node:path";
import type { Plugin } from "vite";

/**
 * Fixes up the import maps which `build.chunkImportMap` adds to the pages.
 *
 * - Vite writes each import map with paths relative to the top of the app, but the browser takes them relative to
 *   the page, so this rewrites them for pages further down, such as `mobile_guide/index.html`.
 * - It allows each import map in its page's Content-Security-Policy, if the page has one, by a hash of its contents:
 *   an import map counts as an inline script, which the policy otherwise does not allow.
 * - It drops the copy of the import map Vite also writes to `importmap.json`, which nothing loads.
 */
export function importMaps(): Plugin {
    const importMapRE = /(<script type="importmap"[^>]*>)([\s\S]*?)(<\/script>)/;
    return {
        name: "element-web:import-maps",
        apply: "build",
        applyToEnvironment: (environment) => environment.name === "client",
        generateBundle: {
            // After Vite has added the import maps to the pages, which it does last
            order: "post",
            handler(_options, bundle) {
                for (const asset of Object.values(bundle)) {
                    if (asset.type !== "asset" || !asset.fileName.endsWith(".html")) continue;
                    let html = asset.source.toString();
                    const importMap = importMapRE.exec(html);
                    if (!importMap) continue;

                    const toTop = path.posix.relative(path.posix.dirname(asset.fileName), ".") || ".";
                    const fromPage = (url: string): string => url.replace(/^\.\//, `${toTop}/`);
                    const { imports } = JSON.parse(importMap[2]) as { imports: Record<string, string> };
                    const map = JSON.stringify({
                        imports: Object.fromEntries(
                            Object.entries(imports).map(([k, v]) => [fromPage(k), fromPage(v)]),
                        ),
                    });
                    html = html.replace(
                        importMapRE,
                        (_, open: string, _map: string, close: string) => open + map + close,
                    );

                    if (/\bscript-src /.test(html)) {
                        // The hash is of the script's contents exactly as they appear in the page
                        const hash = createHash("sha256").update(map).digest("base64");
                        html = html.replace(/\bscript-src /, `script-src 'sha256-${hash}' `);
                    }
                    asset.source = html;
                }
                delete bundle["importmap.json"];
            },
        },
    };
}
