/*
Copyright 2026 Element Creations Ltd

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useCallback } from "react";
import { MessageComposerUrlPreviewView, useViewModel } from "@element-hq/web-shared-components";

import { type MessageComposerUrlPreviewViewModel } from "../../../viewmodels/composer/MessageComposerUrlPreviewViewModel";
import { useScopedRoomContext } from "../../../contexts/ScopedRoomContext";
import { ModuleApi } from "../../../modules/Api";
import dis from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { type FocusComposerPayload } from "../../../dispatcher/payloads/FocusComposerPayload";

export function MessageComposerUrlPreviewWrapper({
    urlPreviewVm: vm,
    moduleApi = ModuleApi.instance,
}: {
    urlPreviewVm: MessageComposerUrlPreviewViewModel;
    moduleApi?: ModuleApi;
}): ReactNode | null {
    const { roomId, timelineRenderingType } = useScopedRoomContext("showUrlPreview", "roomId", "timelineRenderingType");
    const { content } = useViewModel(vm);

    // Removing the last preview leaves focus nowhere, so put it back in this timeline's composer
    const focusComposer = useCallback((): void => {
        dis.dispatch<FocusComposerPayload>({ action: Action.FocusAComposer, context: timelineRenderingType });
    }, [timelineRenderingType]);

    const makeDefaultComposer = (): JSX.Element => (
        <MessageComposerUrlPreviewView vm={vm} removePreview={vm.removePreview} onAllRemoved={focusComposer} />
    );

    const customComponent = moduleApi.customComponents.renderComposerPreview(
        { text: content, roomId: roomId! },
        makeDefaultComposer,
    );
    return customComponent ?? makeDefaultComposer();
}
