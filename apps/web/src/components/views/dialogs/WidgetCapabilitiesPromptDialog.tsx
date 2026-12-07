/*
Copyright 2024,2025 New Vector Ltd.
Copyright 2020, 2021 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type Capability, type WidgetKind } from "matrix-widget-api";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { useCreateAutoDisposedViewModel, WidgetCapabilitiesPromptView } from "@element-hq/web-shared-components";

import BaseDialog from "./BaseDialog";
import { _t } from "../../../languageHandler";
import {
    type WidgetCapabilitiesPromptResult,
    WidgetCapabilitiesPromptViewModel,
} from "../../../viewmodels/widgets/WidgetCapabilitiesPromptViewModel";
import { CapabilityLimitedMatrixClient } from "../../../widgets/CapabilityText";

interface WidgetCapabilitiesPromptDialogProps {
    /**
     * The capabilities the widget is requesting.
     */
    requestedCapabilities: Set<Capability>;
    /**
     * The kind of widget, which changes how capabilities are described.
     */
    widgetKind: WidgetKind; // TODO: Refactor into the Widget class
    /**
     * The client, used to look up rooms named by the capabilities. Passed in because modals render outside
     * the MatrixClientContext provider.
     */
    client: CapabilityLimitedMatrixClient;
    /**
     * Called with the user's answer, or with no result if the dialog was dismissed.
     */
    onFinished: (result?: WidgetCapabilitiesPromptResult) => void;
}

/**
 * Dialog asking the user which of a widget's requested capabilities to approve.
 */
export function WidgetCapabilitiesPromptDialog({
    requestedCapabilities,
    widgetKind,
    client,
    onFinished,
}: WidgetCapabilitiesPromptDialogProps): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(
        () => new WidgetCapabilitiesPromptViewModel({ requestedCapabilities, widgetKind, onFinished, client }),
    );

    return (
        <BaseDialog
            className="mx_WidgetCapabilitiesPromptDialog"
            onFinished={onFinished}
            title={_t("widget|capabilities_dialog|title")}
        >
            <WidgetCapabilitiesPromptView vm={vm} />
        </BaseDialog>
    );
}
