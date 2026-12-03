/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { protocol } from "electron";
import path from "node:path";

/**
 * The scheme the webapp is served from, as in `vector://vector/webapp/`.
 */
export const VECTOR_SCHEME = "vector";

/**
 * Marks the `vector` scheme as privileged. Must be called before the app's `ready` event.
 *
 * Registering it as 'standard' allows things like relative URLs and IndexedDB to work.
 * Marking it as secure means accessing resources from this scheme and HTTPS won't trigger mixed content warnings.
 */
export function registerVectorSchemeAsPrivileged(): void {
    protocol.registerSchemesAsPrivileged([
        {
            scheme: VECTOR_SCHEME,
            privileges: {
                standard: true,
                secure: true,
                supportFetchAPI: true,
            },
        },
    ]);
}

/**
 * Serves the webapp at `vector://vector/webapp/` from the given directory or asar archive.
 *
 * Electron resolves the files itself, without calling back into the main process. It only serves `GET` and `HEAD`
 * requests, refuses any path which would leave `webappPath`, and serves `index.html` for paths ending in `/`.
 * Anything else fails with `net::ERR_FILE_NOT_FOUND`.
 *
 * @param webappPath - absolute path to the webapp directory or asar archive.
 */
export function registerVectorProtocol(webappPath: string): void {
    protocol.registerSource(VECTOR_SCHEME, {
        routes: [
            {
                match: { host: "vector", path: "/webapp/" },
                // getAsarPath returns a path with a trailing "/" appended, which on Windows mixes separators
                source: { type: "directory", root: path.resolve(webappPath) },
            },
        ],
    });
}
