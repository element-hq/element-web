/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type ComponentType, type JSX, type KeyboardEvent, type MouseEvent, Suspense } from "react";
import FocusLock from "react-focus-lock";
import { type MatrixEvent, MatrixEventEvent } from "matrix-js-sdk/src/matrix";
import { CloseIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import AccessibleButton from "../elements/AccessibleButton";
import ErrorBoundary from "../elements/ErrorBoundary";
import Spinner from "../elements/Spinner";
import { _t } from "../../../languageHandler";
import { type DocumentMedia } from "../../../@types/document-viewer";
import { type DocumentViewerProps } from "../../../utils/documentViewer";
import { useTypedEventEmitter } from "../../../hooks/useEventEmitter";
import { getKeyBindingsManager } from "../../../KeyBindingsManager";
import { KeyBindingAction } from "../../../accessibility/KeyboardShortcuts";

/** Props for {@link DocumentLightbox}. */
interface Props {
    /** The viewer for the file. */
    Viewer: ComponentType<DocumentViewerProps>;
    /** The card's media, reused so the file is not fetched again. */
    media: DocumentMedia;
    /** The file's event, if any. Redacting it closes the lightbox. */
    mxEvent?: MatrixEvent;
    /** Closes the lightbox. */
    onFinished: () => void;
}

/** Shows a right panel document full screen, like the image lightbox. */
export function DocumentLightbox({ Viewer, media, mxEvent, onFinished }: Props): JSX.Element {
    useTypedEventEmitter(mxEvent, MatrixEventEvent.BeforeRedaction, onFinished);

    const onKeyDown = (ev: KeyboardEvent): void => {
        if (getKeyBindingsManager().getAccessibilityAction(ev) !== KeyBindingAction.Escape) return;

        ev.stopPropagation();
        ev.preventDefault();
        onFinished();
    };

    // Clicking around the document closes, as for images.
    const onBackdropMouseDown = (ev: MouseEvent<HTMLDivElement>): void => {
        if (ev.target === ev.currentTarget) onFinished();
    };

    const title = media.name ?? _t("document_viewer|title");

    return (
        <FocusLock
            returnFocus={true}
            lockProps={{
                "onKeyDown": onKeyDown,
                "role": "dialog",
                // Keeps Escape working after clicking the document.
                "tabIndex": -1,
                "aria-label": title,
            }}
            className="mx_DocumentLightbox"
        >
            <div className="mx_DocumentLightbox_panel">
                <h1 className="mx_DocumentLightbox_title">{title}</h1>
                <AccessibleButton className="mx_DocumentLightbox_close" title={_t("action|close")} onClick={onFinished}>
                    <CloseIcon />
                </AccessibleButton>
            </div>
            <div className="mx_DocumentLightbox_content" onMouseDown={onBackdropMouseDown}>
                <div className="mx_DocumentLightbox_document">
                    <ErrorBoundary>
                        <Suspense fallback={<Spinner />}>
                            <Viewer media={media} />
                        </Suspense>
                    </ErrorBoundary>
                </div>
            </div>
        </FocusLock>
    );
}
