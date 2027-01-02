/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";
import {
    _t,
    attachmentIcon,
    type MediaPreviewEntryButton,
    type MediaPreviewGroupSnapshot,
} from "@element-hq/web-shared-components";
import { MediaPreviewGroupViewModel } from "./MediaPreviewGroupViewModel";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { type MediaEventHelper } from "../../utils/MediaEventHelper";
import { DownloadIcon, ExpandIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { type MediaEventContent } from "matrix-js-sdk/src/types";
import { FileDownloader } from "../../utils/FileDownloader";
import { fileSize, splitFileName } from "../../utils/FileUtils";
import { documentViewerForEvent, openDocumentViewer } from "../../utils/documentViewer";

export class MBodyTileViewModel extends MediaPreviewGroupViewModel {
    public constructor(mxEvent: MatrixEvent, mediaEventHelper: MediaEventHelper) {
        super(MBodyTileViewModel.buildSnapshot(mxEvent, mediaEventHelper));
    }

    /**
     * Point the tile at a different event, e.g. when the composer reply preview
     * switches to another message without remounting.
     */
    public setEvent(mxEvent: MatrixEvent, mediaEventHelper: MediaEventHelper): void {
        this.setProps(MBodyTileViewModel.buildSnapshot(mxEvent, mediaEventHelper));
    }

    private static buildSnapshot(mxEvent: MatrixEvent, mediaEventHelper: MediaEventHelper): MediaPreviewGroupSnapshot {
        const downloader = new FileDownloader();
        const content = mxEvent.getContent<MediaEventContent>();
        const size = content.info?.size;
        const viewer = documentViewerForEvent(mxEvent);
        // includes the download button if mediaEventHelper is not undefined
        const buttons: MediaPreviewEntryButton[] | undefined = mediaEventHelper && [
            ...(viewer
                ? [{ label: viewer.openLabel(), icon: <ExpandIcon />, onClick: () => openDocumentViewer(mxEvent) }]
                : []),
            {
                label: _t("action|download"),
                icon: <DownloadIcon />,
                onClick: async () => {
                    await downloader.download({
                        blob: await mediaEventHelper.sourceBlob.value, // decrypts transparently if E2EE
                        name: mediaEventHelper.fileName || _t("common|attachment"),
                    });
                },
            },
        ];

        const { extension } = splitFileName(mediaEventHelper.fileName);
        const entrySize = size === undefined ? _t("timeline|m.file|size_unknown") : fileSize(size);
        const entryBody = entrySize + (extension ? ` (${extension.toLowerCase()})` : "");

        return {
            entries: [
                {
                    id: mxEvent.getId()!,
                    type: "text",
                    header: mediaEventHelper.fileName,
                    body: entryBody,
                    buttons,
                    ...attachmentIcon(content.info?.mimetype),
                },
            ],
        } satisfies MediaPreviewGroupSnapshot;
    }
}
