/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type MatrixClient, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { ForwardMessagesView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import BaseDialog from "./BaseDialog";
import { _t } from "../../../languageHandler";
import { BreadcrumbsStore } from "../../../stores/BreadcrumbsStore";
import { ForwardMessagesDialogViewModel } from "../../../viewmodels/room/multi-select/ForwardMessagesDialogViewModel";

/** Props for {@link ForwardMessagesDialog}. */
interface ForwardMessagesDialogProps {
    /** The client to forward with. Dialogs render outside the app's client context, so it has to be passed in. */
    matrixClient: MatrixClient;
    /** The events to forward, ready to send, in the order they should show. */
    events: MatrixEvent[];
    /** The chat the events come from. It isn't offered as a destination. */
    sourceRoomId?: string;
    /**
     * Called when the dialog closes.
     * @param roomIds - The chats the events are being forwarded to, or undefined if the user cancelled.
     */
    onFinished: (roomIds?: string[]) => void;
}

/**
 * Dialog to forward one or more messages to up to five other chats at once. Forwarding starts when the user presses
 * Forward, and carries on after the dialog closes.
 */
export function ForwardMessagesDialog({
    matrixClient,
    events,
    sourceRoomId,
    onFinished,
}: ForwardMessagesDialogProps): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(
        () =>
            new ForwardMessagesDialogViewModel({
                matrixClient,
                events,
                sourceRoomId,
                recentRooms: BreadcrumbsStore.instance.rooms,
                onFinished,
            }),
    );

    return (
        <BaseDialog
            className="mx_ForwardMessagesDialog"
            title={_t("forward|multi_select|title")}
            onFinished={vm.cancel}
        >
            <ForwardMessagesView vm={vm} />
        </BaseDialog>
    );
}
