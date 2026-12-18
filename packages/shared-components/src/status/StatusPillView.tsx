/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type Ref, type HTMLAttributes } from "react";
import { IconButton, MenuItemSlot, Text } from "@vector-im/compound-web";
import { CloseIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { _t, type UserStatus } from "..";
import styles from "./StatusPillView.module.css";

/**
 * Displays a user's status message in a pill format with a button that can be used
 * to clear the status.
 */
export const StatusPillView: React.FC<
    {
        status: UserStatus;
        clearStatus: () => void;
        ref?: Ref<HTMLDivElement>;
        /**
         * A ref to the button that clears the status.
         */
        clearButtonRef?: Ref<HTMLButtonElement>;
    } & HTMLAttributes<HTMLDivElement>
> = ({ status, clearStatus, ref, clearButtonRef, ...props }): JSX.Element => {
    return (
        <div ref={ref} {...props} className={styles.statusPill}>
            <Text as="span" className={styles.menuStatusEmoji}>
                {status.emoji}
            </Text>
            <Text as="span" className={styles.menuStatusText}>
                {status.text}
            </Text>
            {/* Inside a menu, make the button one of its items so the arrow keys reach it. The menu stays
                open, as it does when the button is clicked. Outside a menu, the button is left as it is. */}
            <MenuItemSlot onSelect={(e) => e.preventDefault()}>
                <IconButton
                    ref={clearButtonRef}
                    onClick={clearStatus}
                    aria-label={_t("menus|user_menu|clear_status")}
                    tooltip={_t("menus|user_menu|clear_status")}
                    size="28px"
                >
                    <CloseIcon />
                </IconButton>
            </MenuItemSlot>
        </div>
    );
};
