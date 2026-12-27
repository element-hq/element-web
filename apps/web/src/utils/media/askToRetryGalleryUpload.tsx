/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";

import Modal from "../../Modal";
import ErrorDialog from "../../components/views/dialogs/ErrorDialog";
import QuestionDialog from "../../components/views/dialogs/QuestionDialog";
import { _t } from "../../languageHandler";

/**
 * What to do after some items of a gallery failed to upload: upload them again, upload them again without removing
 * metadata from those it couldn't be removed from, send the gallery without them, or nothing to not send the gallery.
 */
export type GalleryRetryChoice = "retry" | "keepMetadata" | "skip" | undefined;

/**
 * The choices to offer after some items of a gallery failed to upload.
 */
export interface GalleryRetryOptions {
    /** Whether any item could upload if tried again, i.e. it didn't fail in a way that fails again every time. */
    canRetry: boolean;
    /** Whether any item failed because its metadata couldn't be removed, so could be sent with it instead. */
    canKeepMetadata: boolean;
    /**
     * How many items the gallery can be sent without, or 0 to not offer sending it without them, e.g. because no
     * other item was uploaded.
     */
    skipCount: number;
}

/**
 * Asks the user what to do after some items of a gallery failed to upload. The first choice on offer is the primary
 * button. If there is no choice to offer, the user is only told why the items failed.
 *
 * @param description - Why the items failed to upload.
 * @param options - The choices to offer.
 */
export async function askToRetryGalleryUpload(
    description: string,
    { canRetry, canKeepMetadata, skipCount }: GalleryRetryOptions,
): Promise<GalleryRetryChoice> {
    const choices: [Exclude<GalleryRetryChoice, undefined>, string][] = [];
    if (canRetry) choices.push(["retry", _t("action|retry")]);
    if (canKeepMetadata) choices.push(["keepMetadata", _t("upload_file|gallery_send_with_metadata")]);
    if (skipCount > 0) choices.push(["skip", _t("upload_file|gallery_send_without_failed", { count: skipCount })]);

    if (choices.length === 0) {
        Modal.createDialog(ErrorDialog, { title: _t("upload_failed_title"), description });
        return undefined;
    }

    const [[primary, button], ...others] = choices;
    let chosen: GalleryRetryChoice;
    const modal = Modal.createDialog(QuestionDialog, {
        title: _t("upload_failed_title"),
        description,
        button,
        extraButtons:
            others.length > 0
                ? others.map(([choice, label]) => (
                      <button
                          key={choice}
                          type="button"
                          className="mx_LegacyDialogButton"
                          onClick={() => {
                              chosen = choice;
                              modal.close(false);
                          }}
                      >
                          {label}
                      </button>
                  ))
                : undefined,
    });
    const [ok] = await modal.finished;
    return ok ? primary : chosen;
}
