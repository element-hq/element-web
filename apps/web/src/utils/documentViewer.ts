/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ComponentType, lazy } from "react";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { type FileContent, type MediaEventContent } from "matrix-js-sdk/src/types";

import { type DocumentFile, type DocumentMedia } from "../@types/document-viewer";
import { _t } from "../languageHandler";
import { MediaEventHelper } from "./MediaEventHelper";
import { isPdfMimetype } from "./pdfViewer";
import { isMarkdownFile } from "./markdownViewer";
import defaultDispatcher from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import { type OpenDocumentViewerPayload } from "../dispatcher/payloads/OpenDocumentViewerPayload";
import { getGalleryEventOfItem, getGalleryItemIndex } from "./media/galleryEvents";

/** The props every document viewer component takes. */
export interface DocumentViewerProps {
    media: DocumentMedia;
}

/** A viewer for one kind of attachment, shown in the right panel. */
export interface DocumentViewer {
    /** Whether this viewer can open a file with the given mimetype and name. */
    matches: (file: { mimetype?: string; name?: string }) => boolean;
    /** Label for the timeline action that opens the viewer, in the current language. */
    openLabel: () => string;
    /**
     * Renders the attachment. Loaded on first use, so that a viewer's dependencies stay out of the
     * bundle until someone opens a file it handles.
     */
    Component: ComponentType<DocumentViewerProps>;
}

/** Code split a viewer component, typed against the props every viewer takes. */
function lazyViewer(load: () => Promise<ComponentType<DocumentViewerProps>>): ComponentType<DocumentViewerProps> {
    return lazy(() => load().then((Component) => ({ default: Component })));
}

/**
 * The viewers, in the order they are tried: the first whose `matches` accepts a file opens it.
 * Supporting another format is a matter of adding an entry here.
 */
const DOCUMENT_VIEWERS: readonly DocumentViewer[] = [
    {
        matches: ({ mimetype }) => isPdfMimetype(mimetype),
        openLabel: () => _t("pdf_viewer|open"),
        Component: lazyViewer(() =>
            import("../components/views/right_panel/PdfViewer").then((module) => module.PdfViewer),
        ),
    },
    {
        matches: ({ mimetype, name }) => isMarkdownFile(mimetype, name),
        openLabel: () => _t("markdown_viewer|open"),
        Component: lazyViewer(() =>
            import("../components/views/right_panel/MarkdownViewer").then((module) => module.MarkdownViewer),
        ),
    },
];

/** The viewer, if any, that can open this event's attachment. */
export function documentViewerForEvent(mxEvent: MatrixEvent): DocumentViewer | undefined {
    if (!MediaEventHelper.isEligible(mxEvent)) return;

    const content = mxEvent.getContent<MediaEventContent & FileContent>();
    const file = { mimetype: content.info?.mimetype, name: content.filename || content.body };
    return DOCUMENT_VIEWERS.find((viewer) => viewer.matches(file));
}

/** The viewer, if any, that can open a file with this mimetype and name. */
export function documentViewerForFile(file: Pick<DocumentFile, "mimetype" | "name">): DocumentViewer | undefined {
    return DOCUMENT_VIEWERS.find((viewer) => viewer.matches(file));
}

/**
 * Adapt an event's media to the handle a viewer wants, if some viewer can open it. `sourceBlob`
 * decrypts transparently, so the viewer never has to know whether the room is encrypted.
 */
export function documentMediaForEvent(mxEvent: MatrixEvent, helper?: MediaEventHelper): DocumentMedia | undefined {
    if (!documentViewerForEvent(mxEvent)) return;

    const mediaEventHelper = helper ?? new MediaEventHelper(mxEvent);
    const size = mxEvent.getContent<MediaEventContent>().info?.size;

    return {
        uri: mediaEventHelper.media.srcMxc,
        name: mediaEventHelper.fileName,
        size: typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : undefined,
        blob: () => mediaEventHelper.sourceBlob.value,
    };
}

/**
 * Adapt a file to the handle a viewer wants, if some viewer can open it. The file has no MXC URI, so
 * viewers keep no per-file state for it.
 */
export function documentMediaForFile(file: DocumentFile): DocumentMedia | undefined {
    if (!documentViewerForFile(file)) return;

    return { name: file.name, blob: file.blob };
}

/**
 * Open the given event's attachment in the right panel of the room it belongs to. The card picks the
 * viewer with {@link documentViewerForEvent}.
 *
 * An item of a gallery is opened as its gallery and its position in it, as the item event is only made to
 * show the item: it is not in the room, so it cannot be found again after a reload or follow a redaction.
 *
 * Dispatched rather than calling RightPanelStore directly: this module is reached from the message
 * body view models, and the store leads back round to the message bodies via SDKContextClass.
 */
export function openDocumentViewer(mxEvent: MatrixEvent): void {
    defaultDispatcher.dispatch<OpenDocumentViewerPayload>({
        action: Action.OpenDocumentViewer,
        event: getGalleryEventOfItem(mxEvent),
        itemIndex: getGalleryItemIndex(mxEvent),
    });
}

/**
 * Open the given file in the right panel of the room currently being viewed. The card picks the viewer
 * with {@link documentViewerForFile}.
 */
export function openDocumentViewerForFile(file: DocumentFile): void {
    defaultDispatcher.dispatch<OpenDocumentViewerPayload>({
        action: Action.OpenDocumentViewer,
        file,
    });
}
