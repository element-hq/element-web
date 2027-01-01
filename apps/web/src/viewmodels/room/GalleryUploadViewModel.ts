/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    BaseViewModel,
    type GalleryUploadItem,
    type GalleryUploadViewSnapshot,
    type GalleryUploadViewModel as GalleryUploadViewModelInterface,
} from "@element-hq/web-shared-components";

import { estimateGalleryCount } from "../../utils/media/galleryContent";

/**
 * What the user chose to send from the preview of a gallery.
 */
export interface GalleryUploadChoice {
    /** The files to send, in order, without the ones the user removed. */
    files: File[];
    /** The caption as typed, which may be blank. */
    caption: string;
    /** Whether to remove metadata from the files, or undefined if the choice was not offered. */
    stripMetadata?: boolean;
}

interface GalleryUploadViewModelProps {
    /**
     * The images and videos to send as a gallery, in order.
     */
    files: File[];
    /**
     * How many other attached files can't go in a gallery, and are sent as messages of their own.
     */
    otherFileCount: number;
    /**
     * Whether to remove metadata from the files at first, or undefined to not offer the choice.
     */
    stripMetadata?: boolean;
    /**
     * Whether the room is encrypted, which leaves room for fewer items in one gallery.
     */
    encrypted: boolean;
    /**
     * Called with what to send when the user sends the gallery, or with `"back"` when they go back to sending the
     * files one by one.
     */
    onFinished: (choice: GalleryUploadChoice | "back") => void;
}

/**
 * ViewModel for the preview of the images and videos about to be sent as one gallery.
 *
 * Creates an object URL to preview each file, and revokes it once the file is removed or the view model is disposed.
 */
export class GalleryUploadViewModel
    extends BaseViewModel<GalleryUploadViewSnapshot, GalleryUploadViewModelProps>
    implements GalleryUploadViewModelInterface
{
    /** The files still in the gallery, by the ID of their item. */
    private readonly files: Map<string, File>;

    public constructor(props: GalleryUploadViewModelProps) {
        const items: GalleryUploadItem[] = [];
        const files = new Map<string, File>();
        props.files.forEach((file, index) => {
            const id = String(index);
            files.set(id, file);
            items.push({
                id,
                name: file.name,
                kind: file.type.startsWith("video/") ? "video" : "image",
                url: URL.createObjectURL(file),
            });
        });

        super(props, {
            items,
            caption: "",
            otherFileCount: props.otherFileCount,
            galleryCount: estimateGalleryCount(
                items.map((item) => item.name),
                "",
                props.encrypted,
            ),
            stripMetadata: props.stripMetadata,
        });

        this.files = files;
        this.disposables.track(() => {
            for (const item of this.snapshot.current.items) URL.revokeObjectURL(item.url);
        });
    }

    public removeItem = (id: string): void => {
        const { items } = this.snapshot.current;
        const removed = items.find((item) => item.id === id);
        // Keep the last item, as there would be nothing left to send
        if (!removed || items.length <= 1) return;

        URL.revokeObjectURL(removed.url);
        this.files.delete(id);
        const remaining = items.filter((item) => item !== removed);
        this.snapshot.merge({
            items: remaining,
            galleryCount: this.galleryCount(remaining, this.snapshot.current.caption),
        });
    };

    public setCaption = (caption: string): void => {
        this.snapshot.merge({ caption, galleryCount: this.galleryCount(this.snapshot.current.items, caption) });
    };

    public setStripMetadata = (stripMetadata: boolean): void => {
        this.snapshot.merge({ stripMetadata });
    };

    public send = (): void => {
        const { items, caption, stripMetadata } = this.snapshot.current;
        this.props.onFinished({
            files: items.map((item) => this.files.get(item.id)!),
            caption,
            stripMetadata,
        });
    };

    public back = (): void => {
        this.props.onFinished("back");
    };

    /** Estimates how many galleries the items are sent as, with the caption on the first. */
    private galleryCount(items: GalleryUploadItem[], caption: string): number {
        return estimateGalleryCount(
            items.map((item) => item.name),
            caption,
            this.props.encrypted,
        );
    }
}
