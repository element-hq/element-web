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

import { type MultiSelect, MultiSelectEvent } from "../../../models/MultiSelect";
import { TimedToastViewModel } from "../../toast/TimedToastViewModel";
import { _t } from "../../../languageHandler";

/** Props for {@link SelectionBarViewModel}. */
export interface SelectionBarViewModelProps {
    /** The timeline's current selection. */
    instance: MultiSelect;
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

    /** Forward the selected messages. Does nothing until the "Forward to" picker exists. */
    public onForwardClick = (): void => {};
}
