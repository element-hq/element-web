/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type svgr from "vite-plugin-svgr";

import { getMinimumBrowserVersions } from "../supportedBrowsers.ts";

/** Values baked into the app at build time which the tests need too. */
export const sharedDefine = {
    // Worked out at build time so browserslist and its data aren't shipped to the browser
    __MINIMUM_BROWSER_VERSIONS__: JSON.stringify(getMinimumBrowserVersions()),
};

/** How SVGs imported with `?react` become components, in the build and the tests. */
export const svgrOptions: NonNullable<NonNullable<Parameters<typeof svgr>[0]>["svgrOptions"]> = {
    svgProps: {
        "role": "presentation",
        "aria-hidden": "true",
    },
    // props set on the svg will override defaults
    expandProps: "end",
    /**
     * Forwards the React ref to the root SVG element
     * Useful when using things like `asChild` in
     * radix-ui
     */
    ref: true,
};
