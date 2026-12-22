/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type ReactNode } from "react";
import { SelectionBarView, TimedToastView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";
import CheckIcon from "@vector-im/compound-design-tokens/assets/web/icons/check";

import { useMultiSelectContext } from "../../../contexts/MultiSelectContext";
import { useMatrixClientContext } from "../../../contexts/MatrixClientContext";
import { useScopedRoomContext } from "../../../contexts/ScopedRoomContext";
import { type MultiSelect } from "../../../models/MultiSelect";
import { SelectionBarViewModel } from "../../../viewmodels/room/multi-select/SelectionBarViewModel";
import { TimedToastViewModel } from "../../../viewmodels/toast/TimedToastViewModel";

/** Props for {@link SelectionBarOrComposer}. */
interface SelectionBarOrComposerProps {
    /** The composer, shown while the timeline isn't selecting. */
    children: ReactNode;
}

/**
 * Shows the selection bar in place of the composer while the surrounding timeline is selecting messages, and the
 * composer otherwise. Must be inside the timeline's `MultiSelectContextProvider`.
 *
 * It also shows the toast that says messages were forwarded, above whichever of the two is shown, because the
 * composer is back by the time it shows.
 */
export function SelectionBarOrComposer({ children }: SelectionBarOrComposerProps): JSX.Element {
    const instance = useMultiSelectContext()?.instance;
    const forwardedToastViewModel = useCreateAutoDisposedViewModel(() => new TimedToastViewModel());

    return (
        <div className="mx_SelectionBarOrComposer">
            <TimedToastView vm={forwardedToastViewModel} className="mx_SelectionBarOrComposer_toast" Icon={CheckIcon} />
            {instance ? (
                <SelectionBar instance={instance} forwardedToastViewModel={forwardedToastViewModel} />
            ) : (
                children
            )}
        </div>
    );
}

/** Props for {@link SelectionBar}. */
interface SelectionBarProps {
    /** The selection the bar is for. */
    instance: MultiSelect;
    /** The toast to show once the selected messages are forwarded. */
    forwardedToastViewModel: TimedToastViewModel;
}

/** The selection bar for one selection. */
function SelectionBar({ instance, forwardedToastViewModel }: SelectionBarProps): JSX.Element {
    const matrixClient = useMatrixClientContext();
    const { timelineRenderingType } = useScopedRoomContext("timelineRenderingType");
    const vm = useCreateAutoDisposedViewModel(
        () => new SelectionBarViewModel({ instance, matrixClient, forwardedToastViewModel, timelineRenderingType }),
    );
    return <SelectionBarView vm={vm} />;
}
