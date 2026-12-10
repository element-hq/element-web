/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, Suspense, useMemo, useReducer } from "react";
import { type MatrixEvent, MatrixEventEvent } from "matrix-js-sdk/src/matrix";
import { DocumentViewerView } from "@element-hq/web-shared-components";
import { IconButton, Text } from "@vector-im/compound-web";
import FullScreenIcon from "@vector-im/compound-design-tokens/assets/web/icons/full-screen";

import BaseCard from "./BaseCard";
import ErrorBoundary from "../elements/ErrorBoundary";
import Spinner from "../elements/Spinner";
import {
    documentMediaForEvent,
    documentMediaForFile,
    documentViewerForEvent,
    documentViewerForFile,
} from "../../../utils/documentViewer";
import { _t } from "../../../languageHandler";
import { type DocumentFile } from "../../../@types/document-viewer";
import { useTypedEventEmitter } from "../../../hooks/useEventEmitter";
import Modal from "../../../Modal";
import { DocumentLightbox } from "./DocumentLightbox";

interface Props {
    /** The event whose attachment to show. Takes precedence over `file`. */
    mxEvent?: MatrixEvent;
    /** A file that does not come from an event, shown when there is no `mxEvent`. */
    file?: DocumentFile;
    onClose: () => void;
}

/**
 * The right panel card that hosts whichever document viewer can open the event's attachment or the file.
 *
 * The card owns the media handle rather than the viewer, so that re-rendering the panel — which
 * happens on every resize — does not hand the viewer a new `blob` identity and make it reload the file.
 */
export function DocumentViewerCard({ mxEvent, file, onClose }: Props): JSX.Element {
    // Redaction strips the event in place, so nothing else re-renders the card. The update is only
    // scheduled here, and the render runs once the content has gone.
    const [, forceUpdate] = useReducer((count: number) => count + 1, 0);
    useTypedEventEmitter(mxEvent, MatrixEventEvent.BeforeRedaction, forceUpdate);

    // Not memoised, so it is checked again after a redaction. It is a lookup in a fixed list, so the
    // viewer's component stays the same between renders.
    const viewer = mxEvent ? documentViewerForEvent(mxEvent) : file && documentViewerForFile(file);
    const media = useMemo(
        () => (mxEvent ? documentMediaForEvent(mxEvent) : file && documentMediaForFile(file)),
        [mxEvent, file],
    );

    // The store only opens the card for an event a viewer can handle, but the event can stop being
    // one while the card is open, e.g. when the attachment is redacted. A file can also have a mimetype
    // no viewer handles. Show the error rather than an empty panel, so the card can still be closed.
    if (!viewer || !media) {
        return (
            <BaseCard onClose={onClose} header={_t("document_viewer|title")} withoutScrollContainer>
                <DocumentViewerView status="error" />
            </BaseCard>
        );
    }

    const Viewer = viewer.Component;

    const onMaximiseClick = (): void => {
        // Reuse the card's media so the file is not fetched again.
        Modal.createDialog(DocumentLightbox, { Viewer, media, mxEvent }, "mx_Dialog_lightbox", undefined, true);
    };

    // Same markup as BaseCard's string header, plus the maximise button.
    const header = (
        <>
            <div className="mx_BaseCard_header_title">
                <Text
                    size="md"
                    weight="medium"
                    className="mx_BaseCard_header_title_heading"
                    role="heading"
                    aria-level={1}
                >
                    {media.name ?? _t("document_viewer|title")}
                </Text>
            </div>
            <IconButton size="28px" kind="secondary" tooltip={_t("action|maximise")} onClick={onMaximiseClick}>
                <FullScreenIcon />
            </IconButton>
        </>
    );

    return (
        <BaseCard onClose={onClose} header={header} withoutScrollContainer>
            <ErrorBoundary>
                <Suspense fallback={<Spinner />}>
                    <Viewer media={media} />
                </Suspense>
            </ErrorBoundary>
        </BaseCard>
    );
}
