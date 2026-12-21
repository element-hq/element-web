/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type FC, type JSX, useCallback, useContext } from "react";
import { createPortal } from "react-dom";
import { type Room } from "matrix-js-sdk/src/matrix";
import { PortalRoot } from "@vector-im/compound-web";
import { useCreateAutoDisposedViewModel, WidgetPipView } from "@element-hq/web-shared-components";

import { SDKContext } from "../../contexts/SDKContext";
import { useMatrixClientContext } from "../../contexts/MatrixClientContext";
import { useEventEmitterState } from "../../hooks/useEventEmitter";
import { type DocumentPipFrame, DocumentPipStoreEvent } from "../../stores/DocumentPipStore";
import { PipWindowViewModel } from "../../viewmodels/room/PipWindowViewModel";
import RoomAvatar from "../views/avatars/RoomAvatar";

/**
 * Renders the header around a call that is shown in a Picture-in-Picture window without a title bar (see
 * `DocumentPipStore.frame`): the room and a back button, looking like Element Web's own floating PiP.
 * Renders nothing otherwise.
 *
 * It is rendered in Element Web's own React tree and portalled into the window's document, like the call.
 */
export const PipWindowFrame: FC = () => {
    const { documentPipStore } = useContext(SDKContext);
    const client = useMatrixClientContext();
    const getFrame = useCallback(() => documentPipStore.frame, [documentPipStore]);
    const frame = useEventEmitterState(documentPipStore, DocumentPipStoreEvent.Update, getFrame);
    const room = frame ? client.getRoom(frame.call.roomId) : null;
    if (!frame || !room) return null;

    return createPortal(
        // Tooltips belong in the window too, not in the document they are rendered from
        <PortalRoot root={frame.root.ownerDocument.body}>
            <PipWindowFrameView frame={frame} room={room} />
        </PortalRoot>,
        frame.root,
    );
};

const PipWindowFrameView: FC<{ frame: DocumentPipFrame; room: Room }> = ({ frame, room }) => {
    const vm = useCreateAutoDisposedViewModel(
        () => new PipWindowViewModel({ room, call: frame.call, content: frame.content }),
    );
    const Avatar = useCallback(
        ({ size }: { size: string }): JSX.Element => <RoomAvatar size={size} room={room} />,
        [room],
    );
    return <WidgetPipView vm={vm} RoomAvatar={Avatar} variant="window" />;
};
