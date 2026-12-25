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

/** Props for {@link SelectionBarViewModel}. */
export interface SelectionBarViewModelProps {
    /** The timeline's current selection. */
    instance: MultiSelect;
}

/**
 * View model for the selection bar, which replaces the composer while a timeline is selecting messages. It keeps the
 * count up to date and lets the user leave selection mode.
 */
export class SelectionBarViewModel
    extends BaseViewModel<SelectionBarViewSnapshot, SelectionBarViewModelProps>
    implements SelectionBarViewActions
{
    public constructor(props: SelectionBarViewModelProps) {
        super(props, { count: props.instance.count });
        this.disposables.trackListener(props.instance, MultiSelectEvent.Update, this.onUpdate);
    }

    private readonly onUpdate = (): void => {
        this.snapshot.set({ count: this.props.instance.count });
    };

    /** Leave selection mode. */
    public onCancelClick = (): void => {
        this.props.instance.stop();
    };

    /** Forward the selected messages. Does nothing until the "Forward to" picker exists. */
    public onForwardClick = (): void => {};
}
