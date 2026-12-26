/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { UrlPreview } from "shared-types";
import type { MatrixEvent } from "../models/event";
import type { JSX } from "react";

/**
 * A button shown on a URL preview tile, alongside the built-in "Open link" button.
 * @alpha Subject to change.
 */
export type UrlPreviewExtensionButton = {
    /** Icon shown on the button. */
    icon: JSX.Element;
    /** Called when the user clicks the button. */
    onClick: () => void;
    /** Accessible label for the button. */
    label: string;
};

/**
 * Additional content a module can add to a URL preview.
 * @alpha Subject to change.
 */
export type UrlPreviewExtensions = {
    /** Buttons appended after the built-in buttons. */
    buttons?: UrlPreviewExtensionButton[];
};

/**
 * Render a URL preview for a given URL.
 * @param url - The full URL being previewed.
 * @param mxEvent - The room event, if the preview is for an existing Matrix event.
 * @returns A preview, or null if no preview should be visible.
 * @alpha Subject to change.
 */
export type UrlPreviewHandler = (url: string, mxEvent?: MatrixEvent) => Promise<UrlPreview | null>;

/**
 * A function that returns any extensions that may be added to a URL preview.
 * @param preview - The preview item.
 * @param mxEvent - The room event the preview belongs to, if any.
 * @returns Extension data, or null if the handler does not want to change this preview.
 * @alpha Subject to change.
 */
export type UrlPreviewExtensionHandler = (
    preview: UrlPreview,
    mxEvent?: MatrixEvent,
) => Promise<UrlPreviewExtensions | null>;

/**
 * API for changing the way URL previews are handled.
 * @alpha Subject to change.
 */
export interface UrlPreviewApi {
    /**
     * Register a handler function that will be used to generate URL previews
     * for URLs that match a RegExp.
     * @alpha Subject to change.
     */
    registerPreviewHandler(regex: RegExp, handler: UrlPreviewHandler): void;

    /**
     * Register a handler function that will be used to add additional data to URL previews, such as buttons.
     * Every registered handler is called for every preview, and their results are combined.
     * Re-registering with the same `handlerName` will cause the previous handler to be overwritten.
     *
     * @param handlerName - Unique name for the handler.
     * @param handler - The function that provides the extensions for a preview.
     * @alpha Subject to change.
     */
    registerPreviewExtensionsHandler(handlerName: string, handler: UrlPreviewExtensionHandler): void;
}
