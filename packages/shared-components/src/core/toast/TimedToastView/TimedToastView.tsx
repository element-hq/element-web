/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type ComponentType, type JSX, type SVGAttributes } from "react";
import { Toast } from "@vector-im/compound-web";

import { type ViewModel, useViewModel } from "../../viewmodel";

/** What {@link TimedToastView} shows. */
export interface TimedToastViewSnapshot {
    /** The text of the toast. */
    message: string;
    /** Whether the toast is showing. */
    isActive: boolean;
}

/** The view model for {@link TimedToastView}. */
export type TimedToastViewModel = ViewModel<TimedToastViewSnapshot>;

/** Props for {@link TimedToastView}. */
interface TimedToastViewProps {
    /** The view model for the toast. */
    vm: TimedToastViewModel;
    /** Class for the toast, for the parent view to position it. */
    className?: string;
    /** Icon shown before the message, such as a check mark when something worked. */
    Icon?: ComponentType<SVGAttributes<SVGElement>>;
}

/**
 * A short message in a toast that shows for a set time, such as a notice that an action wasn't possible.
 * It renders nothing while it isn't active.
 * The view model decides when it shows and for how long; the parent view decides where it goes.
 *
 * @example
 * ```tsx
 * <TimedToastView vm={toastViewModel} className={styles.toast} Icon={CheckIcon} />
 * ```
 */
export function TimedToastView({ vm, className, Icon }: Readonly<TimedToastViewProps>): JSX.Element | null {
    const { message, isActive } = useViewModel(vm);
    if (!isActive) return null;
    return (
        <Toast className={className} Icon={Icon}>
            {message}
        </Toast>
    );
}
