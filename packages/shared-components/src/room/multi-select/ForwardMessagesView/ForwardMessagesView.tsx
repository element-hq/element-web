/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { Button, Text } from "@vector-im/compound-web";

import styles from "./ForwardMessagesView.module.css";
import { type ViewModel, useViewModel } from "../../../core/viewmodel";
import { Flex } from "../../../core/utils/Flex";
import { useI18n } from "../../../core/i18n/i18nContext";
import { RoomPickerView, type RoomPickerViewActions, type RoomPickerViewSnapshot } from "../../../core/RoomPickerView";

/** What {@link ForwardMessagesView} shows. */
export interface ForwardMessagesViewSnapshot extends RoomPickerViewSnapshot {
    /**
     * The most chats the messages can be forwarded to at once. Once that many are picked, the view says so, and the
     * view model ignores any other chat until one is removed.
     */
    maxRooms: number;
}

/** What {@link ForwardMessagesView} can do. */
export interface ForwardMessagesViewActions extends RoomPickerViewActions {
    /** Forward the messages to the picked chats. */
    forward: () => void;
    /** Close without forwarding. */
    cancel: () => void;
}

/** The view model for {@link ForwardMessagesView}. */
export type ForwardMessagesViewModel = ViewModel<ForwardMessagesViewSnapshot, ForwardMessagesViewActions>;

/** Props for {@link ForwardMessagesView}. */
interface ForwardMessagesViewProps {
    /** The view model for the view. */
    vm: ForwardMessagesViewModel;
}

/**
 * The content of the dialog that forwards messages to other chats: a search field where the picked chats show as
 * pills, the chats to pick from, and the Cancel and Forward buttons. Forward is disabled until a chat is picked.
 *
 * The dialog around it provides the title and the close button.
 *
 * @example
 * ```tsx
 * <ForwardMessagesView vm={forwardMessagesViewModel} />
 * ```
 */
export function ForwardMessagesView({ vm }: Readonly<ForwardMessagesViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { selectedRooms, maxRooms } = useViewModel(vm);
    const isLimitReached = selectedRooms.length >= maxRooms;

    return (
        <Flex direction="column" align="stretch" gap="var(--cpd-space-6x)" className={styles.container}>
            <RoomPickerView vm={vm} className={styles.picker} />
            <div>
                {/* Always rendered, even when empty, so that screen readers announce the notice when it appears. */}
                <Text as="div" size="sm" role="status" className={styles.limit}>
                    {isLimitReached && _t("timeline|multi_select|forward_limit_reached", { count: maxRooms })}
                </Text>
                <Flex gap="var(--cpd-space-4x)" className={styles.buttons}>
                    <Button kind="secondary" size="lg" onClick={vm.cancel}>
                        {_t("action|cancel")}
                    </Button>
                    <Button kind="primary" size="lg" disabled={selectedRooms.length === 0} onClick={vm.forward}>
                        {_t("action|forward")}
                    </Button>
                </Flex>
            </div>
        </Flex>
    );
}
