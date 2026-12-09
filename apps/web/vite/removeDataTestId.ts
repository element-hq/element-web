/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import path from "node:path";
import { transformAsync } from "@babel/core";
import type { Plugin } from "vite";

/**
 * Removes `data-testid` attributes from the JSX in our own source, which only the tests use.
 *
 * Runs before Vite compiles the TypeScript and JSX, so it leaves both in place.
 *
 * @param srcDir - The directory of the source to process.
 */
export function removeDataTestId(srcDir: string): Plugin {
    return {
        name: "element-web:remove-data-testid",
        enforce: "pre",
        apply: "build",

        async transform(code, id) {
            if (!/\.[jt]sx$/.test(id) || !id.startsWith(srcDir + path.sep) || !code.includes("data-testid"))
                return null;

            const result = await transformAsync(code, {
                filename: id,
                babelrc: false,
                configFile: false,
                parserOpts: { plugins: ["jsx", "typescript"] },
                plugins: ["babel-plugin-jsx-remove-data-test-id"],
                sourceMaps: true,
                retainLines: true,
            });
            return result?.code ? { code: result.code, map: result.map } : null;
        },
    };
}
