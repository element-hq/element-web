/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type {
    UrlPreviewHandler,
    UrlPreviewExtensionHandler,
    UrlPreviewApi as IUrlPreviewApi,
} from "@element-hq/element-web-module-api";
import type { MatrixEvent } from "matrix-js-sdk/src/matrix";
import type { MediaPreviewEntryButton } from "@element-hq/web-shared-components";
import type { UrlPreview } from "shared-types";
import { logger as rootLogger } from "matrix-js-sdk/src/logger";

import { getModuleMatrixEvent } from "./models/Event";

const logger = rootLogger.getChild("UrlPreviewApi");

export class UrlPreviewApi implements IUrlPreviewApi {
    private readonly previewHandlers = new Map<RegExp, UrlPreviewHandler>();
    private readonly extensionHandlers = new Map<string, UrlPreviewExtensionHandler>();

    public registerPreviewHandler(regex: RegExp, handler: UrlPreviewHandler): void {
        this.previewHandlers.set(regex, handler);
    }

    public registerPreviewExtensionsHandler(handlerName: string, handler: UrlPreviewExtensionHandler): void {
        this.extensionHandlers.set(handlerName, handler);
    }

    public async getPreview(url: string, mxEvent?: MatrixEvent): Promise<UrlPreview | null> {
        for (const [regex, handler] of this.previewHandlers) {
            // If the regex matches, we skip other handler regardless of the outcome.
            if (url.toString().match(regex)) {
                const moduleEv = (mxEvent && getModuleMatrixEvent(mxEvent)) || undefined;
                return await handler(url, moduleEv);
            }
        }
        return null;
    }

    /**
     * Collect the extensions every registered handler provides for a preview.
     *
     * Handlers run in parallel and their buttons are combined in registration order. A handler that
     * fails is logged and skipped, so one broken module cannot hide the preview or other modules' buttons.
     * Each button's `id` is prefixed with its handler's name, so modules can use the same label without clashing.
     *
     * @param preview - The preview to extend.
     * @param mxEvent - The event the preview belongs to, if any.
     * @returns The combined extensions.
     */
    public async getExtensionsForPreview(
        preview: UrlPreview,
        mxEvent?: MatrixEvent,
    ): Promise<{ buttons?: MediaPreviewEntryButton[] }> {
        const moduleEv = (mxEvent && getModuleMatrixEvent(mxEvent)) || undefined;
        const results = await Promise.all(
            [...this.extensionHandlers].map(async ([name, handler]) => {
                try {
                    const result = await handler(preview, moduleEv);
                    return (result?.buttons ?? []).map((button, i) => ({ ...button, id: `${name}:${i}` }));
                } catch (error) {
                    logger.warn(`URL preview extension handler "${name}" failed`, error);
                    return [];
                }
            }),
        );

        const buttons = results.flat();
        return buttons.length > 0 ? { buttons } : {};
    }
}
