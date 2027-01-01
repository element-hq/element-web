/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { MatrixEvent } from "matrix-js-sdk/src/matrix";
import type { MatrixEvent as ModuleMatrixEvent } from "@element-hq/element-web-module-api";

/**
 * Convert a JS-SDK room MatrixEvent into an object safe for usage with the module API.
 * @param mxEvent The room event.
 * @returns A Matrix event if the event contains a truthy eventId, roomId and sender. Otherwise returns null.
 */
export function getModuleMatrixEvent(mxEvent: MatrixEvent): ModuleMatrixEvent | null {
    const eventId = mxEvent.getId();
    const roomId = mxEvent.getRoomId();
    const sender = mxEvent.sender;
    // Typically we wouldn't expect messages without these keys to be rendered
    // by the timeline, but for the sake of type safety.
    if (!eventId || !roomId || !sender) {
        // Not a message event.
        return null;
    }
    // Find the wireContent, isEncrypted and isLocalEcho on the replacing event if available.
    const contentEvent = mxEvent.replacingEvent() ?? mxEvent;
    return {
        content: mxEvent.getContent(),
        eventId,
        originServerTs: mxEvent.getTs(),
        roomId,
        sender: sender.userId,
        stateKey: mxEvent.getStateKey(),
        type: mxEvent.getType(),
        unsigned: mxEvent.getUnsigned(),
        wireContent: contentEvent.getWireContent(),
        isEncrypted: contentEvent.isEncrypted(),
        isLocalEcho: contentEvent.isSending(),
    };
}
