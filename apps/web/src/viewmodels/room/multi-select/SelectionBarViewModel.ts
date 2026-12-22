/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    BaseViewModel,
    type SelectionBarViewActions,
    type SelectionBarViewSnapshot,
} from "@element-hq/web-shared-components";

import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { type MultiSelect, MultiSelectEvent } from "../../../models/MultiSelect";
import { TimedToastViewModel } from "../../toast/TimedToastViewModel";
import { _t } from "../../../languageHandler";
import Modal from "../../../Modal";
import dis from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { type ViewRoomPayload } from "../../../dispatcher/payloads/ViewRoomPayload";
import { type FocusComposerPayload } from "../../../dispatcher/payloads/FocusComposerPayload";
import { type TimelineRenderingType } from "../../../contexts/RoomContext";
import { getForwardableEvent } from "../../../events/forward/getForwardableEvent";
import { filterBoolean } from "../../../utils/arrays";
import { ForwardMessagesDialog } from "../../../components/views/dialogs/ForwardMessagesDialog";

/** Props for {@link SelectionBarViewModel}. */
export interface SelectionBarViewModelProps {
    /** The timeline's current selection. */
    instance: MultiSelect;
    /** The client the selected messages are forwarded with. */
    matrixClient: MatrixClient;
    /**
     * The toast that says the messages were forwarded. It belongs to the component around the bar, because the bar
     * goes away when the selection stops after forwarding.
     */
    forwardedToastViewModel: TimedToastViewModel;
    /** Which timeline the bar is in, to focus the right composer after forwarding. */
    timelineRenderingType: TimelineRenderingType;
}

/**
 * View model for the selection bar, which replaces the composer while a timeline is selecting messages. It keeps the
 * count up to date, lets the user leave selection mode, and briefly shows a notice when a message isn't selected because
 * the limit is reached.
 */
export class SelectionBarViewModel
    extends BaseViewModel<SelectionBarViewSnapshot, SelectionBarViewModelProps>
    implements SelectionBarViewActions
{
    /** The notice that no more messages can be selected. */
    private readonly timedToastViewModel: TimedToastViewModel;

    public constructor(props: SelectionBarViewModelProps) {
        const timedToastViewModel = new TimedToastViewModel();
        super(props, { count: props.instance.count, timedToastViewModel });
        this.timedToastViewModel = timedToastViewModel;
        this.disposables.track(timedToastViewModel);
        this.disposables.trackListener(props.instance, MultiSelectEvent.Update, this.onUpdate);
        this.disposables.trackListener(props.instance, MultiSelectEvent.LimitReached, this.onLimitReached);
    }

    private readonly onUpdate = (): void => {
        this.snapshot.merge({ count: this.props.instance.count });
    };

    private readonly onLimitReached = (): void => {
        this.timedToastViewModel.show(_t("timeline|multi_select|limit_reached"));
    };

    /** Leave selection mode. */
    public onCancelClick = (): void => {
        this.props.instance.stop();
    };

    /**
     * Open the dialog to forward the selected messages. Cancelling it goes back to the selection as it was. Once the
     * messages are forwarded, the selection stops, and:
     * - with one destination, that chat opens;
     * - with several, the user stays here, a toast says the messages were forwarded and the composer takes focus.
     */
    public onForwardClick = (): void => {
        const { instance, matrixClient } = this.props;
        // Live locations are sent as a static location, as in today's forward dialog.
        const events = filterBoolean(instance.getEvents().map((event) => getForwardableEvent(event, matrixClient)));
        if (events.length === 0) return;

        const { finished } = Modal.createDialog(ForwardMessagesDialog, {
            matrixClient,
            events,
            sourceRoomId: events[0].getRoomId(),
        });
        void finished.then(([roomIds]) => {
            if (!roomIds?.length) return;
            instance.stop();
            this.onForwarded(roomIds);
        });
    };

    /** Show the user where their messages went. */
    private onForwarded(roomIds: string[]): void {
        if (roomIds.length === 1) {
            // The composer of the chat takes focus when it opens.
            dis.dispatch<ViewRoomPayload>({ action: Action.ViewRoom, room_id: roomIds[0], metricsTrigger: undefined });
            return;
        }

        this.props.forwardedToastViewModel.show(_t("forward|multi_select|forwarded"));
        // The dispatch happens after the composer is back in place of the bar.
        dis.dispatch<FocusComposerPayload>({
            action: Action.FocusSendMessageComposer,
            context: this.props.timelineRenderingType,
        });
    }
}
