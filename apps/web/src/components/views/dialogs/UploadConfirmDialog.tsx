/*
Copyright 2024 New Vector Ltd.
Copyright 2019-2021 The Matrix.org Foundation C.I.C.
Copyright 2019 Michael Telatynski <7t3chguy@gmail.com>

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { useCallback, useState, type JSX } from "react";

import { _t } from "../../../languageHandler";
import BaseDialog from "./BaseDialog";
import DialogButtons from "../elements/DialogButtons";
import { fileSize } from "../../../utils/FileUtils";
import {
    attachmentIcon,
    type MediaPreviewGroupEntry,
    type MediaPreviewGroupEntryContent,
    MediaPreviewGroupPreview,
    useCreateAutoDisposedViewModel,
} from "@element-hq/web-shared-components";
import { MediaPreviewGroupViewModel } from "../../../viewmodels/message-body/MediaPreviewGroupViewModel";
import StyledCheckbox from "../elements/StyledCheckbox";
import { useFeatureEnabled } from "../../../hooks/useSettings";
import { canStripFileMetadata } from "../../../utils/media/stripFileMetadata";

interface IProps {
    file: File;
    /** Defaults to 0. */
    currentIndex?: number;
    /** Defaults to 1. */
    totalFiles?: number;
    /**
     * How many images and videos, from this file on, could be sent as one gallery. Offers to send them as a gallery
     * if there are at least two.
     */
    galleryFileCount?: number;
    /**
     * Called when the dialog closes.
     *
     * `stripMetadata` is whether the user chose to remove metadata, which also applies to the remaining files
     * if `uploadAll` is set. It is undefined if no choice was offered, because the labs feature is disabled or
     * metadata can't be removed from this type of file.
     *
     * `sendAsGallery` is set if the user chose to send the images and videos as one gallery.
     */
    onFinished: (
        uploadConfirmed: boolean,
        uploadAll?: boolean,
        stripMetadata?: boolean,
        sendAsGallery?: boolean,
    ) => void;
}

const previewableFormats = ["video", "audio", "image"];
/**
 * previewable formats needs an object URL to be created for the preview
 */
function formatIsPreviewable(mimetype: string): boolean {
    return previewableFormats.includes(mimetype.split("/")[0]);
}

/**
 * objectUrl should only be undefined if mimetype is text
 */
function computePreviewContent(mimeType: string, fileName: string, objectUrl?: string): MediaPreviewGroupEntryContent {
    if (objectUrl === undefined)
        return {
            type: "text",
        };

    switch (mimeType.split("/")[0]) {
        case "image":
            return {
                type: "image",
                imageSize: "full",
                image: objectUrl,
                imageAlt: fileName,
            };
        case "video":
            return {
                type: "video",
                videoSize: "full",
                video: objectUrl,
            };
        case "audio":
            return {
                type: "audio",
                audio: objectUrl,
            };
        default:
            return {
                type: "text",
            };
    }
}

/**
 * Owns the object URL used for the preview so that its lifetime is tied to the lifetime of the
 * view-model: it is revoked when the view-model is disposed, i.e. when the dialog unmounts.
 */
class UploadPreviewViewModel extends MediaPreviewGroupViewModel {
    public constructor(file: File) {
        const mimeType = file.type;
        const objectUrl = formatIsPreviewable(mimeType) ? URL.createObjectURL(file) : undefined;

        const preview: MediaPreviewGroupEntry = {
            id: file.name,
            header: file.name,
            body: fileSize(file.size),
            ...attachmentIcon(mimeType),
            ...computePreviewContent(mimeType, file.name, objectUrl),
        };

        super({ entries: [preview] });

        if (objectUrl !== undefined) this.disposables.track(() => URL.revokeObjectURL(objectUrl));
    }
}

export default function UploadConfirmDialog({
    file,
    currentIndex = 0,
    totalFiles = 1,
    galleryFileCount = 0,
    onFinished,
}: IProps): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(() => new UploadPreviewViewModel(file));
    const offerMetadataChoice = useFeatureEnabled("feature_strip_upload_metadata") && canStripFileMetadata(file.type);
    const [stripMetadata, setStripMetadata] = useState(true);

    let title: string;
    if (totalFiles > 1 && currentIndex !== undefined) {
        title = _t("upload_file|title_progress", {
            current: currentIndex + 1,
            total: totalFiles,
        });
    } else {
        title = _t("upload_file|title");
    }

    const onCancelClick = useCallback((): void => {
        onFinished(false);
    }, [onFinished]);

    const onUploadClick = useCallback((): void => {
        onFinished(true, false, offerMetadataChoice ? stripMetadata : undefined);
    }, [onFinished, offerMetadataChoice, stripMetadata]);

    const onUploadAllClick = useCallback((): void => {
        onFinished(true, true, offerMetadataChoice ? stripMetadata : undefined);
    }, [onFinished, offerMetadataChoice, stripMetadata]);

    const onSendAsGalleryClick = useCallback((): void => {
        onFinished(true, false, offerMetadataChoice ? stripMetadata : undefined, true);
    }, [onFinished, offerMetadataChoice, stripMetadata]);

    let sendAsGalleryButton: JSX.Element | undefined;
    if (galleryFileCount > 1) {
        sendAsGalleryButton = (
            <button onClick={onSendAsGalleryClick} className="mx_LegacyDialogButton" type="button">
                {_t("upload_file|send_as_gallery_button")}
            </button>
        );
    }

    let uploadAllButton: JSX.Element | undefined;
    if (currentIndex + 1 < totalFiles) {
        uploadAllButton = (
            <button onClick={onUploadAllClick} className="mx_LegacyDialogButton" type="button">
                {_t("upload_file|upload_all_button")}
            </button>
        );
    }

    return (
        <BaseDialog
            className="mx_UploadConfirmDialog"
            fixedWidth={false}
            onFinished={onCancelClick}
            title={title}
            contentId="mx_Dialog_content"
        >
            <div id="mx_Dialog_content">
                <div className="mx_UploadConfirmDialog_previewOuter">
                    <div className="mx_UploadConfirmDialog_previewInner">
                        <MediaPreviewGroupPreview vm={vm} />
                    </div>
                </div>
                {offerMetadataChoice && (
                    <StyledCheckbox
                        className="mx_UploadConfirmDialog_stripMetadata"
                        checked={stripMetadata}
                        onChange={(e) => setStripMetadata(e.target.checked)}
                    >
                        {_t("upload_file|strip_metadata")}
                    </StyledCheckbox>
                )}
            </div>

            <DialogButtons
                primaryButton={_t("action|upload")}
                hasCancel={false}
                onPrimaryButtonClick={onUploadClick}
                focus={true}
            >
                {sendAsGalleryButton}
                {uploadAllButton}
            </DialogButtons>
        </BaseDialog>
    );
}
