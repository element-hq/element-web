/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    BaseViewModel,
    type TimedToastViewModel as TimedToastViewModelInterface,
    type TimedToastViewSnapshot,
} from "@element-hq/web-shared-components";

/** How long a timed toast shows by default, in milliseconds. */
export const DEFAULT_TIMED_TOAST_DURATION_MS = 3000;

/**
 * View model for a toast that shows a short message for a set time, then hides itself. Unlike the toasts in
 * `ToastStore`, it has no actions and belongs to the view that shows it. A parent view model creates it, puts it in its own
 * snapshot for its view to render, and calls {@link show} when the message should appear.
 *
 * @example
 * export class MyViewModel extends BaseViewModel<MyViewSnapshot, MyViewModelProps> {
 *     // Kept here as well as in the snapshot, where it has the view's type, which has no `show`.
 *     private readonly toastViewModel: TimedToastViewModel;
 *
 *     public constructor(props: MyViewModelProps) {
 *         const toastViewModel = new TimedToastViewModel();
 *         super(props, { toastViewModel });
 *         this.toastViewModel = toastViewModel;
 *         this.disposables.track(toastViewModel);
 *     }
 *
 *     public showToast(): void {
 *         // Show the toast for four seconds.
 *         this.toastViewModel.show(_t("my_feature|hello"), 4000);
 *     }
 * }
 */
export class TimedToastViewModel
    extends BaseViewModel<TimedToastViewSnapshot, void>
    implements TimedToastViewModelInterface
{
    /** Hides the toast once its time is up. */
    private hideTimer?: number;

    public constructor() {
        super(undefined, { message: "", isActive: false });
        this.disposables.track(() => clearTimeout(this.hideTimer));
    }

    /**
     * Show the toast with `message`, then hide it after `duration`. Calling this while the toast is showing replaces
     * the message and keeps it up for the full `duration` again.
     * @param message - The text of the toast, already translated.
     * @param duration - How long to show the toast, in milliseconds. Defaults to {@link DEFAULT_TIMED_TOAST_DURATION_MS}.
     */
    public show(message: string, duration = DEFAULT_TIMED_TOAST_DURATION_MS): void {
        clearTimeout(this.hideTimer);
        this.snapshot.merge({ message, isActive: true });
        this.hideTimer = setTimeout(() => {
            this.snapshot.merge({ isActive: false });
        }, duration);
    }
}
