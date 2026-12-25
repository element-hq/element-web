/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type ReactNode } from "react";
import { SelectionBarView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import { useMultiSelectContext } from "../../../contexts/MultiSelectContext";
import { type MultiSelect } from "../../../models/MultiSelect";
import { SelectionBarViewModel } from "../../../viewmodels/room/multi-select/SelectionBarViewModel";

/** Props for {@link SelectionBarOrComposer}. */
interface SelectionBarOrComposerProps {
    /** The composer, shown while the timeline isn't selecting. */
    children: ReactNode;
}

/**
 * Shows the selection bar in place of the composer while the surrounding timeline is selecting messages, and the
 * composer otherwise. Must be inside the timeline's `MultiSelectContextProvider`.
 */
export function SelectionBarOrComposer({ children }: SelectionBarOrComposerProps): JSX.Element {
    const instance = useMultiSelectContext()?.instance;
    if (!instance) return <>{children}</>;
    return <SelectionBar instance={instance} />;
}

/** The selection bar for one selection. */
function SelectionBar({ instance }: { instance: MultiSelect }): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(() => new SelectionBarViewModel({ instance }));
    return <SelectionBarView vm={vm} />;
}
