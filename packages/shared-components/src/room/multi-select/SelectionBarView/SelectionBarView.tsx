/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { Button, Text } from "@vector-im/compound-web";
import ForwardIcon from "@vector-im/compound-design-tokens/assets/web/icons/forward";

import styles from "./SelectionBarView.module.css";
import { type ViewModel, useViewModel } from "../../../core/viewmodel";
import { Flex } from "../../../core/utils/Flex";
import { useI18n } from "../../../core/i18n/i18nContext";
import { TimedToastView, type TimedToastViewModel } from "../../../core/toast/TimedToastView";

/** What {@link SelectionBarView} shows. */
export interface SelectionBarViewSnapshot {
    /** How many messages are selected. Forward is disabled when this is 0. */
    count: number;
    /** The toast shown above the bar, such as the notice that no more messages can be selected. */
    timedToastViewModel: TimedToastViewModel;
}

/** What {@link SelectionBarView} can do. */
export interface SelectionBarViewActions {
    /** Leave selection mode. */
    onCancelClick: () => void;
    /** Forward the selected messages. */
    onForwardClick: () => void;
}

/** The view model for {@link SelectionBarView}. */
export type SelectionBarViewModel = ViewModel<SelectionBarViewSnapshot, SelectionBarViewActions>;

/** Props for {@link SelectionBarView}. */
interface SelectionBarViewProps {
    /** The view model for the selection bar. */
    vm: SelectionBarViewModel;
}

/**
 * The bar shown in place of the composer while a timeline is selecting messages. It shows how many messages are
 * selected, a button to leave selection mode and a button to forward the selection.
 *
 * When the bar is narrow, such as in the right panel, the count shows just the number.
 *
 * When the user tries to select more messages than allowed, a toast saying so floats above the bar.
 *
 * @example
 * ```tsx
 * <SelectionBarView vm={selectionBarViewModel} />
 * ```
 */
export function SelectionBarView({ vm }: Readonly<SelectionBarViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { count, timedToastViewModel } = useViewModel(vm);

    return (
        <Flex className={styles.container} align="center" justify="space-between" gap="var(--cpd-space-4x)">
            <Flex className={styles.count} align="center" gap="var(--cpd-space-2x)">
                <ForwardIcon className={styles.icon} width="24px" height="24px" aria-hidden={true} />
                <Text size="md" className={styles.countText}>
                    {_t(
                        "timeline|multi_select|n_selected",
                        { count },
                        { suffix: (sub) => <span className={styles.suffix}>{sub}</span> },
                    )}
                </Text>
            </Flex>
            <Flex className={styles.actions} align="center" gap="var(--cpd-space-4x)">
                <Button kind="secondary" size="md" onClick={vm.onCancelClick}>
                    {_t("action|cancel")}
                </Button>
                <Button kind="primary" size="md" disabled={count === 0} onClick={vm.onForwardClick}>
                    {_t("action|forward")}
                </Button>
            </Flex>
            <TimedToastView vm={timedToastViewModel} className={styles.limitToast} />
        </Flex>
    );
}
