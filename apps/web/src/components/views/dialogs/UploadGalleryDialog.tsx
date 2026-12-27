/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { GalleryUploadView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import BaseDialog from "./BaseDialog";
import { _t } from "../../../languageHandler";
import { useFeatureEnabled } from "../../../hooks/useSettings";
import { canStripFileMetadata } from "../../../utils/media/stripFileMetadata";
import { type GalleryUploadChoice, GalleryUploadViewModel } from "../../../viewmodels/room/GalleryUploadViewModel";

interface UploadGalleryDialogProps {
    /**
     * The images and videos to send as a gallery, in order.
     */
    files: File[];
    /**
     * How many other attached files can't go in a gallery, and are sent as messages of their own.
     */
    otherFileCount: number;
    /**
     * Whether the user chose to remove metadata in the upload dialog before this one, if they were offered the choice.
     */
    stripMetadata?: boolean;
    /**
     * Called with what to send when the user sends the gallery, with `"back"` when they go back to sending the files
     * one by one, or with nothing when they close the dialog to cancel the upload.
     */
    onFinished: (choice?: GalleryUploadChoice | "back") => void;
}

/**
 * Dialog previewing the images and videos about to be sent as one gallery, where the user can remove any of them
 * and add a caption.
 */
export function UploadGalleryDialog({
    files,
    otherFileCount,
    stripMetadata,
    onFinished,
}: UploadGalleryDialogProps): JSX.Element {
    const offerMetadataChoice =
        useFeatureEnabled("feature_strip_upload_metadata") && files.some((file) => canStripFileMetadata(file.type));
    const vm = useCreateAutoDisposedViewModel(
        () =>
            new GalleryUploadViewModel({
                files,
                otherFileCount,
                stripMetadata: offerMetadataChoice ? (stripMetadata ?? true) : undefined,
                onFinished,
            }),
    );

    return (
        <BaseDialog
            className="mx_UploadGalleryDialog"
            onFinished={() => onFinished()}
            title={_t("upload_file|gallery_title")}
        >
            <GalleryUploadView vm={vm} />
        </BaseDialog>
    );
}
