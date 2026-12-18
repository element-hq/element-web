/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    linkIcon,
    type MediaPreviewEntryButton,
    type MediaPreviewGroupCollapse,
    type MediaPreviewGroupEntry,
    type MediaPreviewGroupEntryContent,
} from "@element-hq/web-shared-components";
import { type UrlPreview } from "shared-types";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";

import { MediaPreviewGroupViewModel } from "./MediaPreviewGroupViewModel";
import ImageView from "../../components/views/elements/ImageView";
import Modal from "../../Modal";
import { type UrlPreviewApi } from "../../modules/UrlPreviewApi";

/** Footer of a link preview: the link's host, e.g. "github.com". Site name if the link cannot be parsed. */
function previewHost(preview: UrlPreview): string {
    if (!URL.canParse(preview.link)) return preview.siteName;
    return new URL(preview.link).hostname.toLowerCase().replace(/^www\./, "");
}

/**
 * Props for {@link UrlPreviewMediaGroupViewModel}.
 */
export interface UrlPreviewMediaGroupViewModelProps {
    /** The URL previews to show. */
    previews: UrlPreview[];
    /** Collapse settings for the group, if there are more previews than are shown. */
    collapse?: MediaPreviewGroupCollapse;
    /** The event the previews belong to, passed on to modules. */
    mxEvent?: MatrixEvent;
    /** Module API used to fetch extra buttons for each preview. */
    moduleUrlPreviewApi: UrlPreviewApi;
    /** Called with a preview's link when the user closes that preview. */
    onHidePreview: (link: string) => void;
}

/**
 * The parts of {@link UrlPreviewMediaGroupViewModelProps} that can change after creation.
 */
export type UrlPreviewMediaGroupUpdate = Omit<
    UrlPreviewMediaGroupViewModelProps,
    "moduleUrlPreviewApi" | "onHidePreview"
>;

/**
 * Shows a group of URL previews as media preview tiles, including any buttons modules add to them.
 */
export class UrlPreviewMediaGroupViewModel extends MediaPreviewGroupViewModel {
    private readonly moduleUrlPreviewApi: UrlPreviewApi;
    private readonly onHidePreview: (link: string) => void;
    /** Incremented on every update, so module buttons fetched for an older set of previews can be discarded. */
    private generation = 0;

    public constructor({ moduleUrlPreviewApi, onHidePreview, ...update }: UrlPreviewMediaGroupViewModelProps) {
        super({ entries: [], collapse: update.collapse });
        this.moduleUrlPreviewApi = moduleUrlPreviewApi;
        this.onHidePreview = onHidePreview;
        this.setPreviews(update);
    }

    /**
     * Replace the previews shown in the group.
     *
     * The tiles are shown straight away with the built-in buttons. Module buttons are added once
     * every module has responded, so a slow module does not delay the preview itself.
     *
     * @param update - The previews to show, with their collapse settings and event.
     */
    public setPreviews({ previews, collapse, mxEvent }: UrlPreviewMediaGroupUpdate): void {
        const generation = ++this.generation;
        this.snapshot.merge({ entries: previews.map((preview) => this.previewToEntry(preview)), collapse });
        void this.addModuleButtons(previews, mxEvent, generation);
    }

    private async addModuleButtons(
        previews: UrlPreview[],
        mxEvent: MatrixEvent | undefined,
        generation: number,
    ): Promise<void> {
        const extensions = await Promise.all(
            previews.map((preview) => this.moduleUrlPreviewApi.getExtensionsForPreview(preview, mxEvent)),
        );
        if (this.isDisposed || generation !== this.generation) return;
        if (!extensions.some((extension) => extension.buttons?.length)) return;

        this.snapshot.merge({
            entries: previews.map((preview, i) => this.previewToEntry(preview, extensions[i].buttons)),
        });
    }

    // Side layout: image left, title/description/host right. The title is the link, so no button.
    // Show the og:image if there is one, else the site logo, else text only.
    private previewToEntry(preview: UrlPreview, moduleButtons: MediaPreviewEntryButton[] = []): MediaPreviewGroupEntry {
        let content: MediaPreviewGroupEntryContent;
        if (preview.image !== undefined) {
            const image = preview.image;
            content = {
                type: "image",
                // Prefer the thumbnail: the original may be large and animated.
                image: image.imageThumb ?? image.imageFull,
                imageAlt: preview.title,
                imageSize: "thumbnail",
                imageOnClick: () => {
                    Modal.createDialog(
                        ImageView,
                        {
                            src: image.imageFull, // full-res URL
                            name: `Thumbnail of ${preview.title}`,
                            width: image.width,
                            height: image.height,
                            fileSize: image.fileSize,
                        },
                        "mx_Dialog_lightbox",
                        undefined,
                        true,
                    );
                },
            };
        } else if (preview.siteIcon !== undefined) {
            content = {
                type: "image",
                image: preview.siteIcon,
                imageAlt: previewHost(preview),
                imageSize: "logo",
            };
        } else {
            // Neither an image nor a logo: show the link icon in their place.
            content = {
                type: "text",
                ...linkIcon(),
            };
        }

        return {
            id: preview.link,
            layout: "side",
            header: preview.title,
            headerUrl: preview.link,
            body: preview.description?.trim() ?? "",
            footer: previewHost(preview),
            buttons: moduleButtons,
            onDismiss: () => this.onHidePreview(preview.link),
            ...content,
        };
    }
}
