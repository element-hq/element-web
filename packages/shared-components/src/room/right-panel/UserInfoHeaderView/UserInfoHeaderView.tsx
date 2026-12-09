/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type ReactNode, useState } from "react";
import classNames from "classnames";
import { Avatar, Heading, IconButton, Text, Tooltip } from "@vector-im/compound-web";
import { CopyIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { type I18nApi } from "@element-hq/element-web-module-api";

import styles from "./UserInfoHeaderView.module.css";
import { type ViewModel, useViewModel } from "../../../core/viewmodel";
import { Flex } from "../../../core/utils/Flex";
import { useI18n } from "../../../core/i18n/i18nContext";
import { formatDuration } from "../../../core/utils/DateUtils";
import { type UserStatus } from "../../../core/userStatus";
import { StatusTextView } from "../../../status/StatusTextView";

/**
 * The presence state of a user, as shown in the user info header.
 */
export type UserInfoHeaderPresenceState = "online" | "idle" | "offline" | "busy" | "unreachable" | "unknown";

/**
 * Presence information for a user.
 */
export interface UserInfoHeaderPresence {
    /**
     * The user's presence state.
     */
    state: UserInfoHeaderPresenceState;
    /**
     * Milliseconds since the user was last active. Zero or undefined means unknown.
     */
    lastActiveAgo?: number;
    /**
     * Whether the user is active right now. When true, `lastActiveAgo` is only approximate and is not shown.
     */
    currentlyActive?: boolean;
}

/**
 * The user's local time.
 */
export interface UserInfoHeaderTimezone {
    /**
     * The IANA timezone name, e.g. `"Europe/London"`. Shown in a tooltip.
     */
    timezone: string;
    /**
     * The user's current local time, formatted for display.
     */
    friendly: string;
}

/**
 * Snapshot data for the user info header.
 */
export interface UserInfoHeaderViewSnapshot {
    /**
     * The user's Matrix ID. Shown under the name, and copied by the copy button.
     */
    userId: string;
    /**
     * The user's display name, shown as the heading.
     */
    displayName: string;
    /**
     * HTTP URL of the user's avatar image. When unset, the avatar shows the first letter of the display name.
     */
    avatarUrl?: string;
    /**
     * Whether to show the avatar at a smaller size, e.g. while the encryption panel is open.
     */
    compactAvatar: boolean;
    /**
     * The user's status message. Hidden when unset.
     */
    status?: UserStatus;
    /**
     * The user's presence. Hidden when unset.
     */
    presence?: UserInfoHeaderPresence;
    /**
     * The user's local time. Hidden when unset.
     */
    timezone?: UserInfoHeaderTimezone;
}

/**
 * User actions emitted by the user info header.
 */
export interface UserInfoHeaderViewActions {
    /**
     * Invoked when the user clicks the avatar.
     */
    onAvatarClick: () => void;
    /**
     * Invoked when the user clicks the copy button. Copies the user ID to the clipboard.
     * @returns Whether the copy succeeded.
     */
    copyUserId: () => Promise<boolean>;
}

/**
 * View model contract for the user info header.
 */
export type UserInfoHeaderViewModel = ViewModel<UserInfoHeaderViewSnapshot, UserInfoHeaderViewActions>;

interface UserInfoHeaderViewProps {
    /**
     * The view model for the user info header.
     */
    vm: UserInfoHeaderViewModel;
    /**
     * Additional class names for the root element.
     */
    className?: string;
    /**
     * Content shown below the profile details, such as the verification section.
     */
    children?: ReactNode;
}

/**
 * The header of the user info right panel: the user's avatar, display name, status, presence,
 * local time and Matrix ID, followed by any extra content passed as children.
 *
 * @example
 * ```tsx
 * <UserInfoHeaderView vm={userInfoHeaderViewModel}>
 *     <VerificationSection />
 * </UserInfoHeaderView>
 * ```
 */
export function UserInfoHeaderView({ vm, className, children }: Readonly<UserInfoHeaderViewProps>): JSX.Element {
    const i18n = useI18n();
    const _t = i18n.translate;
    const { userId, displayName, avatarUrl, compactAvatar, status, presence, timezone } = useViewModel(vm);

    return (
        <div className={classNames(styles.userInfoHeader, className)}>
            <div className={classNames(styles.avatar, { [styles.compact]: compactAvatar })}>
                <Avatar
                    className={styles.avatarImage}
                    id={userId}
                    name={displayName}
                    src={avatarUrl}
                    size={compactAvatar ? "72px" : "120px"}
                    title={userId}
                    onClick={vm.onAvatarClick}
                    aria-label={_t("common|user_avatar")}
                    // Avatar's default role="img" is invalid ARIA once it renders as a <button>
                    role="button"
                    aria-live="off"
                />
            </div>

            <Flex className={styles.profile} direction="column" align="center" gap="var(--cpd-space-1x)">
                <Heading className={styles.name} size="sm" weight="semibold" as="h1" dir="auto">
                    {displayName}
                </Heading>
                {status && <StatusTextView status={status} />}
                {presence && (
                    <Text
                        as="div"
                        size="sm"
                        className={classNames(styles.presence, { [styles.online]: presence.state === "online" })}
                    >
                        {formatPresence(presence, i18n)}
                    </Text>
                )}
                {timezone && (
                    <Tooltip label={timezone.timezone}>
                        <Text as="div" size="sm" className={styles.timezone}>
                            {timezone.friendly}
                        </Text>
                    </Tooltip>
                )}
                <Text as="div" size="sm" weight="semibold" className={styles.userId} data-testid="userinfo-mxid">
                    <span>{userId}</span>
                    <CopyButton onCopy={vm.copyUserId} />
                </Text>
            </Flex>

            {children}
        </div>
    );
}

interface CopyButtonProps {
    /**
     * Copies the text.
     * @returns Whether the copy succeeded.
     */
    onCopy: () => Promise<boolean>;
}

/**
 * Icon button that copies text and then shows whether the copy succeeded in its tooltip.
 */
function CopyButton({ onCopy }: Readonly<CopyButtonProps>): JSX.Element {
    const { translate: _t } = useI18n();
    // Set after a copy attempt, and cleared when the tooltip closes so it reads "Copy" again.
    const [result, setResult] = useState<string>();

    const onClick = async (e: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
        e.preventDefault();
        const successful = await onCopy();
        setResult(successful ? _t("common|copied") : _t("error|failed_copy"));
    };

    return (
        <IconButton
            className={styles.copyButton}
            tooltip={result ?? _t("action|copy")}
            onClick={onClick}
            onTooltipOpenChange={(open: boolean) => {
                if (!open) setResult(undefined);
            }}
            size="28px"
            // Work around miscalculated padding on 28px button: https://github.com/element-hq/compound/issues/409
            style={{ padding: "4px" }}
        >
            <CopyIcon />
        </IconButton>
    );
}

/**
 * Builds the translated presence text, e.g. "Online" or "Idle for 5m".
 */
function formatPresence({ state, lastActiveAgo, currentlyActive }: UserInfoHeaderPresence, i18n: I18nApi): string {
    const _t = i18n.translate;

    // Busy and unreachable users are shown as such whether or not they are active.
    if (state === "busy") return _t("presence|busy");
    if (state === "unreachable") return _t("presence|unreachable");

    if (!currentlyActive && lastActiveAgo !== undefined && lastActiveAgo > 0) {
        const duration = formatDuration(lastActiveAgo, i18n);
        switch (state) {
            case "online":
                return _t("presence|online_for", { duration });
            case "idle":
                return _t("presence|idle_for", { duration });
            case "offline":
                return _t("presence|offline_for", { duration });
            default:
                return _t("presence|unknown_for", { duration });
        }
    }

    switch (state) {
        case "online":
            return _t("presence|online");
        case "idle":
            return _t("presence|idle");
        case "offline":
            return _t("presence|offline");
        default:
            return _t("presence|unknown");
    }
}
