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
 * so each attempt also retries the chunk's stylesheets.
 *
 * Each retry uses the same URL, which only helps in browsers which do not keep a failed module fetch
 * ("retriable module loading": Chrome and Edge 156, Firefox 155). There, a retry fetches the module
 * again, and a module which then loads is the same instance as everywhere else imports. Safari (27.2)
 * and older browsers keep the failure for as long as the page is open, so a retry of a JavaScript
 * module fails at once, and only reloading the page gets past it; a failed stylesheet is still retried,
 * as Vite adds it to the page again. A cache-busting query, as webpack used, would get past a failed
 * module but not a failed module it imports, and gives a second copy of the module under a new URL.
 *
 * Imports of computed specifiers, such as modules from the config, are left alone, as are those in
 * modules without an `import` or `export` statement, which may be CommonJS.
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
