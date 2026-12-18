/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Page } from "@playwright/test";

/**
 * Allows the widget on screen which is asking for permission to load.
 *
 * Widgets set up through the client API, as the tests do, are not ones the user added using the app, so the user is
 * asked before they load, once per device.
 */
export async function allowWidgetToLoad(page: Page): Promise<void> {
    // Scoped to the widget's prompt, as other things on screen, such as toasts, have a button of the same name
    await page.locator(".mx_AppPermission").getByRole("button", { name: "Continue" }).click();
}
