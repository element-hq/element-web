/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { GalleryUploadView } from "@element-hq/web-shared-components";

import BaseDialog from "./BaseDialog";
import { _t } from "../../../languageHandler";
import { type GalleryUploadChoice, type GalleryUploadViewModel } from "../../../viewmodels/room/GalleryUploadViewModel";

interface UploadGalleryDialogProps {
    /**
     * The view model of the preview. It is owned by whoever opens the dialog rather than by the dialog, so that the
     * preview keeps the user's changes if the dialog is hidden behind another dialog for a while.
     */
    vm: GalleryUploadViewModel;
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
export function UploadGalleryDialog({ vm, onFinished }: UploadGalleryDialogProps): JSX.Element {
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
