/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { IntegrationManagerInviteView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import BaseDialog from "./BaseDialog";
import { _t } from "../../../languageHandler";
import { IntegrationManagerInviteViewModel } from "../../../viewmodels/integrations/IntegrationManagerInviteViewModel";

interface IntegrationManagerInviteDialogProps {
    /**
     * The client to invite with. Passed in because modals render outside the MatrixClientContext provider.
     */
    client: MatrixClient;
    /**
     * The room the integration manager wants to invite the user to.
     */
    room: Room;
    /**
     * The Matrix ID of the user the integration manager wants to invite.
     */
    userId: string;
    /**
     * Called with whether the user confirmed the invite, or with nothing if the dialog was dismissed. When the user
     * confirmed, `warnedSharesHistory` is whether the dialog was warning them that the room's history would be
     * shared at the time.
     */
    onFinished: (confirmed?: boolean, warnedSharesHistory?: boolean) => void;
}

/**
 * Dialog asking the user to confirm an invite which an integration manager wants to send on their behalf.
 */
export function IntegrationManagerInviteDialog({
    client,
    room,
    userId,
    onFinished,
}: IntegrationManagerInviteDialogProps): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(
        () => new IntegrationManagerInviteViewModel({ client, room, userId, onFinished }),
    );

    return (
        <BaseDialog
            className="mx_IntegrationManagerInviteDialog"
            onFinished={onFinished}
            title={_t("integration_manager|invite_dialog_title", { userId })}
        >
            <IntegrationManagerInviteView vm={vm} />
        </BaseDialog>
    );
}
