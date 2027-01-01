/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import {
    BaseViewModel,
    GalleryBodyViewLayout,
    type GalleryBodyViewSnapshot,
    type GalleryBodyViewModel as GalleryBodyViewModelInterface,
} from "@element-hq/web-shared-components";

import { getGalleryItems, isVisualGallery } from "../../utils/media/galleryEvents";

export interface GalleryBodyViewModelProps {
    /**
     * The gallery event to show.
     */
    mxEvent: MatrixEvent;
    /**
     * Whether to show every item from the start, e.g. when exporting the chat, rather than only the first few.
     */
    expanded?: boolean;
}

/**
 * View model for the body of a gallery message (MSC4274).
 *
 * Galleries of only images and videos are shown as a grid, any other gallery as a list. Only the first few items
 * are shown until the user asks for the others, and the user can go back to showing only those.
 */
export class GalleryBodyViewModel
    extends BaseViewModel<GalleryBodyViewSnapshot, GalleryBodyViewModelProps>
    implements GalleryBodyViewModelInterface
{
    private static readonly computeItems = (
        mxEvent: MatrixEvent,
    ): Pick<GalleryBodyViewSnapshot, "layout" | "itemCount"> => {
        const items = getGalleryItems(mxEvent.getContent()) ?? [];
        return {
            layout: isVisualGallery(items) ? GalleryBodyViewLayout.GRID : GalleryBodyViewLayout.LIST,
            itemCount: items.length,
        };
    };

    public constructor(props: GalleryBodyViewModelProps) {
        // A gallery shown expanded from the start stays that way, so it has no button to collapse it
        super(props, {
            ...GalleryBodyViewModel.computeItems(props.mxEvent),
            expanded: !!props.expanded,
            collapsible: !props.expanded,
        });
    }

    public expand = (): void => {
        this.snapshot.merge({ expanded: true });
    };

    public collapse = (): void => {
        this.snapshot.merge({ expanded: false });
    };

    /**
     * Show another event, or the same event after its content changed, e.g. once decrypted or edited.
     */
    public setEvent(mxEvent: MatrixEvent): void {
        this.props = { ...this.props, mxEvent };
        this.snapshot.merge(GalleryBodyViewModel.computeItems(mxEvent));
    }
}
