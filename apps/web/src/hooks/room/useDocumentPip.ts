/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type Room } from "matrix-js-sdk/src/matrix";
import { useCallback, useContext } from "react";

import { useCall, useConnectionState } from "../useCall";
import { ConnectionState, ElementCall } from "../../models/Call";
import { useSettingValue } from "../useSettings";
import { useEventEmitterState } from "../useEventEmitter";
import { DocumentPipStoreEvent } from "../../stores/DocumentPipStore";
import { type LocalRoom } from "../../models/LocalRoom";
import { SDKContext } from "../../contexts/SDKContext";
import PlatformPeg from "../../PlatformPeg";

/**
 * Whether, and how, the room's call can be shown in a Picture-in-Picture window (see `DocumentPipStore`).
 *
 * Available only with `feature_element_call_document_pip`, for a connected call rendered by the Element Call
 * React component (the `feature_element_call_react` transport), on a platform that can open the window.
 */
export const useDocumentPip = (
    room: Room | LocalRoom,
): {
    /** Whether the button to move the call into a Picture-in-Picture window should be offered. */
    available: boolean;
    /** Whether the room's call is in the Picture-in-Picture window right now. */
    active: boolean;
    /** Moves the call into the window, or brings it back. Must be called from a user gesture. */
    toggle: () => void;
} => {
    const { documentPipStore } = useContext(SDKContext);
    const call = useCall(room.roomId);
    const connected = useConnectionState(call) === ConnectionState.Connected;
    const usingReactComponent = useSettingValue("feature_element_call_react");
    const documentPipEnabled = useSettingValue("feature_element_call_document_pip");
    const shownCall = useEventEmitterState(documentPipStore, DocumentPipStoreEvent.Update, () => documentPipStore.call);

    const elementCall = call instanceof ElementCall ? call : null;
    const active = elementCall !== null && shownCall === elementCall;
    const supported = PlatformPeg.get()?.supportsPipWindow() ?? false;
    const available = supported && documentPipEnabled && usingReactComponent && connected && elementCall !== null;

    const toggle = useCallback((): void => {
        if (elementCall === null) return;
        if (active) documentPipStore.close();
        else void documentPipStore.open(elementCall);
    }, [documentPipStore, elementCall, active]);

    return { available, active, toggle };
};
