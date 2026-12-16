/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { createElement } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { tearDownAfterTest } from "test-utils/teardown";
import { MatrixEvent } from "matrix-js-sdk/src/matrix";
import type { UrlPreview } from "shared-types";
import type { MediaPreviewGroupEntry, MediaPreviewEntryButton } from "@element-hq/web-shared-components";
import type { UrlPreviewExtensions } from "@element-hq/element-web-module-api";

import { UrlPreviewMediaGroupViewModel } from "./UrlPreviewMediaGroupViewModel";
import { UrlPreviewApi } from "../../modules/UrlPreviewApi";
import Modal from "../../Modal";
import ImageView from "../../components/views/elements/ImageView";

const TEXT_PREVIEW: UrlPreview = {
    link: "https://example.org/text",
    showTooltipOnLink: false,
    title: "Text page",
    siteName: "example.org",
    description: "A page without an image",
};

const IMAGE_PREVIEW: UrlPreview = {
    link: "https://example.org/image",
    showTooltipOnLink: false,
    title: "Image page",
    siteName: "example.org",
    image: {
        imageThumb: "https://example.org/thumb.png",
        imageFull: "https://example.org/full.png",
        playable: false,
        width: 480,
        height: 320,
        fileSize: 100_000,
    },
};

const mkButton = (label: string): MediaPreviewEntryButton => ({
    label,
    icon: createElement("svg"),
    onClick: vi.fn(),
});

/** Labels of the buttons on each entry. */
const buttonLabels = (entries: MediaPreviewGroupEntry[]): string[][] =>
    entries.map((entry) => entry.buttons?.map((button) => button.label) ?? []);

describe("UrlPreviewMediaGroupViewModel", () => {
    let api: UrlPreviewApi;
    let onHidePreview: (link: string) => void;

    const createVm = (
        previews: UrlPreview[],
        collapse?: ConstructorParameters<typeof UrlPreviewMediaGroupViewModel>[0]["collapse"],
    ): UrlPreviewMediaGroupViewModel =>
        tearDownAfterTest(
            new UrlPreviewMediaGroupViewModel({ previews, collapse, moduleUrlPreviewApi: api, onHidePreview }),
        );

    beforeEach(() => {
        api = new UrlPreviewApi();
        onHidePreview = vi.fn();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("shows a preview without an image as a text entry", () => {
        const vm = createVm([TEXT_PREVIEW]);

        expect(vm.getSnapshot().entries).toEqual([
            expect.objectContaining({
                id: TEXT_PREVIEW.link,
                type: "text",
                layout: "side",
                header: "Text page",
                headerUrl: TEXT_PREVIEW.link,
                body: "A page without an image",
                footer: "example.org",
                // The link icon stands in for the missing image.
                icon: expect.anything(),
            }),
        ]);
    });

    it.each([undefined, "", "   "])("leaves the body empty when the description is %j", (description) => {
        const vm = createVm([{ ...TEXT_PREVIEW, description }]);

        expect(vm.getSnapshot().entries[0].body).toBe("");
    });

    it("shows the link's host without www as the footer", () => {
        const vm = createVm([{ ...TEXT_PREVIEW, link: "https://www.GitHub.com/element-hq" }]);

        expect(vm.getSnapshot().entries[0].footer).toBe("github.com");
    });

    it("shows the site logo when there is no image", () => {
        const vm = createVm([{ ...TEXT_PREVIEW, siteIcon: "https://example.org/logo.png" }]);

        expect(vm.getSnapshot().entries[0]).toEqual(
            expect.objectContaining({
                type: "image",
                image: "https://example.org/logo.png",
                imageAlt: "example.org",
                imageSize: "logo",
            }),
        );
    });

    it("shows the thumbnail and opens the full image in the lightbox", () => {
        const createDialog = vi.spyOn(Modal, "createDialog").mockReturnValue({} as never);
        const vm = createVm([IMAGE_PREVIEW]);

        const [entry] = vm.getSnapshot().entries;
        expect(entry).toEqual(
            expect.objectContaining({
                type: "image",
                image: "https://example.org/thumb.png",
                imageAlt: "Image page",
                imageSize: "thumbnail",
            }),
        );
        if (entry.type !== "image") throw new Error("Expected an image entry");

        entry.imageOnClick?.();

        expect(createDialog).toHaveBeenCalledWith(
            ImageView,
            {
                src: "https://example.org/full.png",
                name: "Thumbnail of Image page",
                width: 480,
                height: 320,
                fileSize: 100_000,
            },
            "mx_Dialog_lightbox",
            undefined,
            true,
        );
    });

    it("uses the full image when there is no thumbnail", () => {
        const vm = createVm([{ ...IMAGE_PREVIEW, image: { ...IMAGE_PREVIEW.image!, imageThumb: undefined } }]);

        expect(vm.getSnapshot().entries[0]).toEqual(expect.objectContaining({ image: "https://example.org/full.png" }));
    });

    it("hides a preview when it is closed", () => {
        const vm = createVm([TEXT_PREVIEW]);

        vm.getSnapshot().entries[0].onDismiss!();

        expect(onHidePreview).toHaveBeenCalledWith(TEXT_PREVIEW.link);
    });

    it("exposes the collapse settings", () => {
        const collapse = { collapsed: true, hiddenCount: 2, onToggle: vi.fn() };
        const vm = createVm([TEXT_PREVIEW], collapse);

        expect(vm.getSnapshot().collapse).toBe(collapse);

        vm.setPreviews({ previews: [TEXT_PREVIEW] });

        expect(vm.getSnapshot().collapse).toBeUndefined();
    });

    it("shows the previews before module buttons are available", () => {
        api.registerPreviewExtensionsHandler("pending", () => new Promise(() => {}));

        const vm = createVm([TEXT_PREVIEW]);

        expect(buttonLabels(vm.getSnapshot().entries)).toEqual([[]]);
    });

    it("adds module buttons to the previews they are for", async () => {
        const moduleButton = mkButton("Module button");
        api.registerPreviewExtensionsHandler("test", async (preview) =>
            preview.link === IMAGE_PREVIEW.link ? { buttons: [moduleButton] } : null,
        );

        const vm = createVm([TEXT_PREVIEW, IMAGE_PREVIEW]);

        await vi.waitFor(() => expect(buttonLabels(vm.getSnapshot().entries)).toEqual([[], ["Module button"]]));
        expect(vm.getSnapshot().entries[1].buttons![0]).toEqual({ ...moduleButton, id: "test:0" });
    });

    it("passes the event to the module API", async () => {
        const getExtensions = vi.spyOn(api, "getExtensionsForPreview");
        const firstEvent = new MatrixEvent({ event_id: "$first" });
        const secondEvent = new MatrixEvent({ event_id: "$second" });

        const vm = tearDownAfterTest(
            new UrlPreviewMediaGroupViewModel({
                previews: [TEXT_PREVIEW],
                mxEvent: firstEvent,
                moduleUrlPreviewApi: api,
                onHidePreview,
            }),
        );
        expect(getExtensions).toHaveBeenLastCalledWith(TEXT_PREVIEW, firstEvent);

        vm.setPreviews({ previews: [TEXT_PREVIEW], mxEvent: secondEvent });
        expect(getExtensions).toHaveBeenLastCalledWith(TEXT_PREVIEW, secondEvent);
    });

    it("does not notify subscribers again when no module adds buttons", async () => {
        const handler = vi.fn().mockResolvedValue(null);
        api.registerPreviewExtensionsHandler("test", handler);
        const vm = createVm([TEXT_PREVIEW]);
        const listener = vi.fn();
        vm.subscribe(listener);

        await vi.waitFor(() => expect(handler).toHaveBeenCalled());
        await Promise.resolve();

        expect(listener).not.toHaveBeenCalled();
    });

    it("ignores module buttons fetched for previews that have since been replaced", async () => {
        const pending: Array<(extensions: UrlPreviewExtensions) => void> = [];
        api.registerPreviewExtensionsHandler(
            "test",
            () => new Promise<UrlPreviewExtensions>((resolve) => pending.push(resolve)),
        );

        const vm = createVm([TEXT_PREVIEW]);
        vm.setPreviews({ previews: [IMAGE_PREVIEW] });
        await vi.waitFor(() => expect(pending).toHaveLength(2));

        // The newer request finishes first, then the stale one.
        pending[1]({ buttons: [mkButton("New")] });
        await vi.waitFor(() => expect(buttonLabels(vm.getSnapshot().entries)).toEqual([["New"]]));
        pending[0]({ buttons: [mkButton("Stale")] });
        await new Promise((resolve) => setTimeout(resolve));

        expect(vm.getSnapshot().entries).toHaveLength(1);
        expect(vm.getSnapshot().entries[0].id).toBe(IMAGE_PREVIEW.link);
        expect(buttonLabels(vm.getSnapshot().entries)).toEqual([["New"]]);
    });

    it("does not update after being disposed", async () => {
        let resolve!: (extensions: UrlPreviewExtensions) => void;
        api.registerPreviewExtensionsHandler("test", () => new Promise((r) => (resolve = r)));
        const vm = new UrlPreviewMediaGroupViewModel({
            previews: [TEXT_PREVIEW],
            moduleUrlPreviewApi: api,
            onHidePreview,
        });
        const before = vm.getSnapshot();
        await vi.waitFor(() => expect(resolve).toBeDefined());

        vm.dispose();
        resolve({ buttons: [mkButton("Late")] });
        await new Promise((r) => setTimeout(r));

        expect(vm.getSnapshot()).toBe(before);
    });
});
