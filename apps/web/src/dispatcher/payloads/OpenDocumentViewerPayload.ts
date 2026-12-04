/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixEvent } from "matrix-js-sdk/src/matrix";

import { type Action } from "../actions";
import { type ActionPayload } from "../payloads";
import { type DocumentCustomView, type DocumentFile } from "../../@types/document-viewer";

/**
 * Open a document in the document viewer: an event's attachment, a {@link DocumentFile}, or a
 * {@link DocumentCustomView} that a module renders.
 */
export type OpenDocumentViewerPayload = ActionPayload & {
    action: Action.OpenDocumentViewer;
} & (
        | {
              /** The event whose attachment should be opened in its document viewer. */
              event: MatrixEvent;
              file?: never;
              custom?: never;
          }
        | {
              event?: never;
              /** A document file. It opens in the room currently being viewed. */
              file: DocumentFile;
              custom?: never;
          }
        | {
              event?: never;
              file?: never;
              /** A view rendered by a module. It opens in the room currently being viewed. */
              custom: DocumentCustomView;
          }
    );
