/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */
import type { Page } from "playwright-core";
import { test as base } from "./services.js";

/**
 * This is the width the panel by default.
 * Rounding this number to a whole number would mean updating a whole
 * bunch of screenshots.
 */
const LEFT_PANEL_WIDTH = "368.6875px";

export type TestFixtures = {
    /**
     * Whether the left panel should have its width fixed.
     * This is done because the library that we use for rendering collapsible
     * panels uses math to calculate the width which can sometimes leads to +/-1px
     * difference. While this does not matter to the user, it can lead to screenshot
     * tests failing.
     * Defaults to true, should be set to false via {@link base.use} when you want to test the collapse
     * behaviour.
     */
    lockLeftPanelWidth: boolean;
};

export const test = base.extend<TestFixtures>({
    lockLeftPanelWidth: true,
    page: async ({ lockLeftPanelWidth, page }, use) => {
        const listener = async (page: Page) => {
            try {
                await page.addStyleTag({
                    content: `
                        #left-panel {
                            flex: 0 0 ${LEFT_PANEL_WIDTH} !important;
                        }
                        /*
                         * The library sizes panels with flex-grow fractions that add up to 1. With the left
                         * panel's share taken out, the rest add up to less than 1, and a browser then hands
                         * out only that fraction of the free space. Let them grow to fill it.
                         */
                        #left-panel ~ [data-panel] {
                            flex-grow: 1 !important;
                        }
                `,
                });
            } catch (e) {
                console.error("Failed to add style tag to stabilize left panel", e);
            }
        };
        if (lockLeftPanelWidth) page.on("load", listener);
        await use(page);
        if (lockLeftPanelWidth) page.off("load", listener);
    },
});
