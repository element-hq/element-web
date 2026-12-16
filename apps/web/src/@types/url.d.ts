/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// Importing a file with ?url gives its URL rather than running it, in both webpack and Vite/Vitest
declare module "*?url" {
    const url: string;
    export default url;
}
