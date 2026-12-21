/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    BaseViewModel,
    type WidgetPipViewSnapshot,
    type WidgetPipViewModel as WidgetPipViewModelInterface,
} from "@element-hq/web-shared-components";
import { type Room, RoomEvent } from "matrix-js-sdk/src/matrix";
import React, { type FC } from "react";

import { Action } from "../../dispatcher/actions";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { type ViewRoomPayload } from "../../dispatcher/payloads/ViewRoomPayload";
import { type ElementCall } from "../../models/Call";
import PlatformPeg from "../../PlatformPeg";

export interface Props {
    /** The room of the call. */
    room: Room;
    /** The call shown in the Picture-in-Picture window. */
    call: ElementCall;
    /** The element holding the call's DOM tree (see `DocumentPipFrame.content`). */
    content: HTMLElement;
}

/**
 * The view model for a `WidgetPipView` that fills a Picture-in-Picture window without a title bar (see
 * `DocumentPipStore`), so that the window looks like Element Web's own floating PiP.
 */
export class PipWindowViewModel
    extends BaseViewModel<WidgetPipViewSnapshot, Props>
    implements WidgetPipViewModelInterface
{
    public constructor(props: Props) {
        super(props, { widgetId: props.call.widget.id, roomName: props.room.name, roomId: props.room.roomId });
        this.disposables.trackListener(props.room, RoomEvent.Name, this.onRoomName);
    }

    /**
     * Brings the call back into the room's call view, in Element Web's own window. Opening the call view
     * is what closes the Picture-in-Picture window (see `DocumentPipStore`).
     */
    public onBackClick = (ev: React.MouseEvent): void => {
        ev.preventDefault();
        ev.stopPropagation();
        defaultDispatcher.dispatch<ViewRoomPayload>({
            action: Action.ViewRoom,
            room_id: this.props.room.roomId,
            view_call: true,
            metricsTrigger: "WebFloatingCallWindow",
        });
        // The call is in that window from now on, which may be behind others
        PlatformPeg.get()?.focusWindow();
    };

    /** The window is moved by the platform (the view's header is its drag region), not from here. */
    public onStartMoving = (): void => {};

    /**
     * Where the call goes in the view's layout. The call's DOM tree is not rendered here: the element
     * holding it is moved in.
     */
    public persistentAppComponent: FC = () => (
        // `contents`, so that the moved element is laid out by the view as if it were rendered directly
        <div style={{ display: "contents" }} ref={this.adoptContent} />
    );

    private readonly adoptContent = (host: HTMLDivElement | null): void => {
        if (host && this.props.content.parentElement !== host) host.appendChild(this.props.content);
    };

    private readonly onRoomName = (): void => {
        this.snapshot.merge({ roomName: this.props.room.name });
    };
}
