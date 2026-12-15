/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import preview from "../../../../.storybook/preview";
import React, { type JSX } from "react";
import { DocumentViewerView, type DocumentViewerViewProps } from "./DocumentViewerView";

function DocumentViewerStory(props: DocumentViewerViewProps): JSX.Element {
    return (
        <div style={{ width: 420, height: 560 }}>
            <DocumentViewerView {...props}>
                <div style={{ padding: 16 }}>The document surface, drawn by the viewer built on this shell.</div>
            </DocumentViewerView>
        </div>
    );
}

const meta = preview.meta({
    title: "Room/Right Panel/DocumentViewerView",
    component: DocumentViewerStory,
    tags: ["autodocs"],
    parameters: {
        layout: "centered",
    },
    argTypes: {
        status: {
            options: ["loading", "ready", "error"],
            control: { type: "select" },
        },
    },
    args: {
        status: "ready",
    },
});

export const Ready = meta.story();

export const WithToolbar = meta.story({
    args: {
        toolbar: <span>Toolbar controls</span>,
    },
});

export const Loading = meta.story({
    args: {
        status: "loading",
    },
});

export const ErrorState = meta.story({
    args: {
        status: "error",
    },
});
