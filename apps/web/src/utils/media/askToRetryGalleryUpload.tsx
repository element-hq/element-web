/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";

import Modal from "../../Modal";
import QuestionDialog from "../../components/views/dialogs/QuestionDialog";
import { _t } from "../../languageHandler";

/**
 * What to do after some items of a gallery failed to upload: upload them again, send the gallery without them, or
 * nothing to not send the gallery.
 */
export type GalleryRetryChoice = "retry" | "skip" | undefined;

/**
 * Asks the user what to do after some items of a gallery failed to upload.
 *
 * @param description - Why the items failed to upload.
 * @param skipCount - How many items the gallery can be sent without, or 0 to not offer sending it without them,
 *     e.g. because no other item was uploaded.
 */
export async function askToRetryGalleryUpload(description: string, skipCount: number): Promise<GalleryRetryChoice> {
    let skip = false;
    const modal = Modal.createDialog(QuestionDialog, {
        title: _t("upload_failed_title"),
        description,
        button: _t("action|retry"),
        extraButtons:
            skipCount > 0 ? (
                <button
                    type="button"
                    className="mx_LegacyDialogButton"
                    onClick={() => {
                        skip = true;
                        modal.close(false);
                    }}
                >
                    {_t("upload_file|gallery_send_without_failed", { count: skipCount })}
                </button>
            ) : undefined,
    });
    const [retry] = await modal.finished;
    if (skip) return "skip";
    return retry ? "retry" : undefined;
}
