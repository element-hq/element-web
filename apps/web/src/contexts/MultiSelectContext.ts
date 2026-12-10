/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createContext, useContext } from "react";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";

import { type MultiSelect, type MultiSelectAction } from "../models/MultiSelect";

/** What a timeline that can select events gives the components inside it. */
export interface MultiSelectContextValue {
    /**
     * The timeline's selection while it is selecting, otherwise null. Read and change it here, for example
     * {@link MultiSelect.watchEvent} for tiles and {@link MultiSelect.stop} for Cancel. A new selection gets a new
     * instance, so don't hold on to one after it stops.
     */
    instance: MultiSelect | null;
    /**
     * Start selecting with this event selected, sorted the way this timeline shows its events. Stops any selection in
     * another timeline. Does nothing until the timeline's events are loaded.
     * @param event - The event the action was chosen on.
     * @param action - The action the selection is for.
     */
    startSelection(event: MatrixEvent, action: MultiSelectAction): void;
}

/**
 * Provided by `MultiSelectContextProvider` around a timeline that can select events. Null outside one, while the
 * `feature_multi_select_forward` Labs flag is off, and while the timeline can't select (for example during search).
 */
export const MultiSelectContext = createContext<MultiSelectContextValue | null>(null);
MultiSelectContext.displayName = "MultiSelectContext";

/** The surrounding timeline's selection, or null if it can't select events. */
export function useMultiSelectContext(): MultiSelectContextValue | null {
    return useContext(MultiSelectContext);
}
