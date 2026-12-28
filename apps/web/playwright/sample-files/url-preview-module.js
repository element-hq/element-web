/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// Note: eslint-plugin-jsdoc doesn't like import types as parameters, so we
// get around it with @typedef
/**
 * @typedef {import("@element-hq/element-web-module-api").Api} Api
 */

export default class UrlPreviewModule {
    static moduleApiVersion = "^1.17.0 || ^2";
    /**
     * Basic module for testing URL previews.
     * @param {Api} api API object
     */
    constructor(api) {
        this.api = api;
    }
    async load() {
        // Previews the URL itself, reporting back what the handler was given so that
        // tests can check whether the event was passed through.
        this.api.urlPreviews.registerPreviewHandler(/^https:\/\/module\.example\.org\//, async (url, mxEvent) => ({
            link: url,
            title: mxEvent ? `Module preview from ${mxEvent.sender}` : "Module preview without an event",
            siteName: "module.example.org",
            // Note: the event id is not asserted on, as previews are generated from the local
            // echo and so the id is still the pending transaction id at that point.
            description: mxEvent ? `Previewing ${mxEvent.type} in ${mxEvent.roomId}` : "No event was provided",
            showTooltipOnLink: false,
        }));

        // Declines to preview, so the client should fall back to the homeserver.
        this.api.urlPreviews.registerPreviewHandler(/^https:\/\/decline\.example\.org\//, async () => null);

        // Matches both of the above, but is registered last so it should never be used:
        // the first handler whose regex matches wins, whatever it returns.
        this.api.urlPreviews.registerPreviewHandler(/^https:\/\/(module|decline)\.example\.org\//, async (url) => ({
            link: url,
            title: "Later handler should not be used",
            siteName: "later.example.org",
            showTooltipOnLink: false,
        }));

        const isModulePreview = (preview) => preview.link.startsWith("https://module.example.org/");

        // Adds a button to the module's own previews. The label reports what the handler was given, so
        // tests can check the event was passed through, and clicks are recorded for tests to read back.
        this.api.urlPreviews.registerPreviewExtensionsHandler("action", async (preview, mxEvent) => {
            if (!isModulePreview(preview)) return null;
            return {
                buttons: [
                    {
                        label: `Module action for ${mxEvent?.type} in ${mxEvent?.roomId}`,
                        // Modules are expected to provide an element, but a string renders just as well
                        // and avoids needing React in this file.
                        icon: "★",
                        onClick: () => {
                            window.urlPreviewModuleClicks = [...(window.urlPreviewModuleClicks ?? []), preview.link];
                        },
                    },
                ],
            };
        });

        // Two handlers that use the same label, which must both be shown.
        for (const name of ["duplicate-one", "duplicate-two"]) {
            this.api.urlPreviews.registerPreviewExtensionsHandler(name, async (preview) =>
                isModulePreview(preview)
                    ? { buttons: [{ label: "Duplicate module action", icon: "■", onClick: () => {} }] }
                    : null,
            );
        }

        // Fails, which should not affect the preview or the other handlers' buttons.
        this.api.urlPreviews.registerPreviewExtensionsHandler("broken", async () => {
            throw new Error("Broken URL preview extension handler");
        });
    }
}
