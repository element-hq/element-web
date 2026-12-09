/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { parseSync, type Plugin } from "vite";
import MagicString from "magic-string";

const HELPER_ID = "virtual:element-web/retry-import";
const RESOLVED_HELPER_ID = "\0" + HELPER_ID;

/** Options for {@link retryDynamicImports}. */
interface Options {
    /** How many more times to try a failed import. */
    maxRetries: number;
    /** How long to wait before each retry, in milliseconds. */
    retryDelay: number;
}

/**
 * Retries dynamic imports which fail, such as on a flaky connection
 * (https://github.com/element-hq/element-web/issues/25277).
 *
 * Every `import("...")` in the build, our own and our dependencies', becomes
 * `retryImport(() => import("..."))`. Vite then wraps the inner `import()` in its preload helper,
 * so each attempt also retries the chunk's stylesheets and preloads.
 *
 * Each retry uses the same URL. Browsers do not keep a failed module fetch, so a retry fetches it
 * again, and a module which then loads is the same instance as everywhere else imports. (Safari does
 * keep the failure of a module that a dynamically imported one depends on, so retries cannot help there.)
 * A cache-busting query, as webpack used, would give a second copy of the module under a new URL.
 *
 * Imports of computed specifiers, such as modules from the config, are left alone.
 */
export function retryDynamicImports(options: Options): Plugin {
    return {
        name: "element-web:retry-dynamic-imports",
        apply: "build",

        resolveId(id) {
            return id === HELPER_ID ? RESOLVED_HELPER_ID : null;
        },

        load(id) {
            if (id !== RESOLVED_HELPER_ID) return null;
            return `
                export async function retryImport(load) {
                    for (let retry = 1; retry <= ${options.maxRetries}; retry++) {
                        try {
                            return await load();
                        } catch {
                            await new Promise((resolve) => setTimeout(resolve, ${options.retryDelay}));
                        }
                    }
                    return load();
                }
            `;
        },

        transform: {
            // Only modules which might have dynamic imports; not CSS, JSON and so on
            filter: { code: "import(" },
            handler(code, id) {
                if (id === RESOLVED_HELPER_ID || !/\.[cm]?[jt]sx?(\?|$)/.test(id)) return null;

                const { module, errors } = parseSync(id, code);
                // Adding an `import` would change how a CommonJS module is bundled
                if (errors.length || !module.hasModuleSyntax) return null;

                const s = new MagicString(code);
                for (const dynamicImport of module.dynamicImports) {
                    const specifier = code.slice(dynamicImport.moduleRequest.start, dynamicImport.moduleRequest.end);
                    if (!/^(["'`])[^"'`$]*\1$/.test(specifier)) continue;
                    s.appendLeft(dynamicImport.start, "__retryImport(() => ");
                    s.appendRight(dynamicImport.end, ")");
                }
                if (!s.hasChanged()) return null;

                s.prepend(`import { retryImport as __retryImport } from ${JSON.stringify(HELPER_ID)};\n`);
                return { code: s.toString(), map: s.generateMap({ hires: "boundary" }) };
            },
        },
    };
}
