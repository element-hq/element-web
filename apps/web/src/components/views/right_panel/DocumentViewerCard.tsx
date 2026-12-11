/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, Suspense, useMemo, useReducer } from "react";
import { type MatrixEvent, MatrixEventEvent } from "matrix-js-sdk/src/matrix";
import { DocumentViewerView } from "@element-hq/web-shared-components";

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
import { type DocumentCustomView, type DocumentFile } from "../../../@types/document-viewer";
import { useTypedEventEmitter } from "../../../hooks/useEventEmitter";

interface Props {
    /** The event whose attachment to show. Takes precedence over `file`. */
    mxEvent?: MatrixEvent;
    /** A file that does not come from an event, shown when there is no `mxEvent`. */
    file?: DocumentFile;
    /** A view a module renders, shown when there is neither `mxEvent` nor `file`. */
    custom?: DocumentCustomView;
    onClose: () => void;
}

/**
 * The right panel card that hosts whichever document viewer can open the event's attachment or the file.
 *
 * The card owns the media handle rather than the viewer, so that re-rendering the panel — which
 * happens on every resize — does not hand the viewer a new `blob` identity and make it reload the file.
 */
export function DocumentViewerCard({ mxEvent, file, custom, onClose }: Props): JSX.Element {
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

    if (!mxEvent && !file && custom) {
        return (
            <BaseCard onClose={onClose} header={custom.title ?? _t("document_viewer|title")} withoutScrollContainer>
                <ErrorBoundary>{custom.render()}</ErrorBoundary>
            </BaseCard>
        );
    }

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

    return (
        // Name the card after the file being read; BaseCard ellipsizes a title too long to fit.
        <BaseCard onClose={onClose} header={media.name ?? _t("document_viewer|title")} withoutScrollContainer>
            <ErrorBoundary>
                <Suspense fallback={<Spinner />}>
                    <Viewer media={media} />
                </Suspense>
            </ErrorBoundary>
        </BaseCard>
    );
}
