/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { Alert, Avatar, Button, InlineSpinner, Text } from "@vector-im/compound-web";

import styles from "./IntegrationManagerInviteView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { Flex } from "../../core/utils/Flex";
import { useI18n } from "../../core/i18n/i18nContext";

/** Snapshot data for the prompt confirming an invite requested by an integration manager. */
export interface IntegrationManagerInviteViewSnapshot {
    /** The Matrix ID of the user the integration manager wants to invite. */
    userId: string;
    /** The display name of the user to invite, if known. */
    displayName?: string;
    /** The URL of the avatar of the user to invite, if any. */
    avatarUrl?: string;
    /** The name of the room the user would be invited to. */
    roomName: string;
    /** Whether the room's history visibility lets the user read messages sent before they were invited. */
    sharesHistory: boolean;
    /** Whether the room is encrypted, in which case inviting the user shares the keys to its history. */
    encrypted: boolean;
    /** Whether the invitee's profile is still loading. */
    loading: boolean;
}

/** User actions emitted by the prompt confirming an invite requested by an integration manager. */
export interface IntegrationManagerInviteViewActions {
    /** Invoked when the user confirms the invite. */
    invite: () => void;
    /** Invoked when the user declines the invite. */
    cancel: () => void;
}

/** View model contract for the prompt confirming an invite requested by an integration manager. */
export type IntegrationManagerInviteViewModel = ViewModel<
    IntegrationManagerInviteViewSnapshot,
    IntegrationManagerInviteViewActions
>;

interface IntegrationManagerInviteViewProps {
    /**
     * The view model for the prompt.
     */
    vm: IntegrationManagerInviteViewModel;
}

/**
 * Asks the user to confirm an invite which an integration manager wants to send on their behalf, warning them when
 * the invitee would be able to read the room's history.
 *
 * @example
 * ```tsx
 * <IntegrationManagerInviteView vm={integrationManagerInviteViewModel} />
 * ```
 */
export function IntegrationManagerInviteView({ vm }: Readonly<IntegrationManagerInviteViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { userId, displayName, avatarUrl, roomName, sharesHistory, encrypted, loading } = useViewModel(vm);
    const name = displayName || userId;

    return (
        <Flex direction="column" align="stretch" gap="var(--cpd-space-6x)">
            <Text size="lg" className={styles.description}>
                {_t(
                    "integration_manager|invite_description",
                    { userId, roomName },
                    { b: (sub) => <strong>{sub}</strong> },
                )}
            </Text>
            <Flex
                align="center"
                justify={loading ? "center" : "start"}
                gap="var(--cpd-space-4x)"
                className={styles.invitee}
            >
                {loading ? (
                    <InlineSpinner role="progressbar" aria-label={_t("common|loading")} />
                ) : (
                    <>
                        <Avatar id={userId} name={name} src={avatarUrl} size="44px" />
                        <Flex direction="column" className={styles.inviteeDetails}>
                            <Text weight="semibold" className={styles.inviteeName}>
                                {name}
                            </Text>
                            <Text size="sm" className={styles.inviteeUserId}>
                                {userId}
                            </Text>
                        </Flex>
                    </>
                )}
            </Flex>
            {sharesHistory && (
                <Alert
                    type="critical"
                    className={styles.warning}
                    title={
                        encrypted
                            ? _t("integration_manager|invite_history_warning_encrypted", { userId })
                            : _t("integration_manager|invite_history_warning_unencrypted", { userId })
                    }
                >
                    {_t("integration_manager|invite_history_warning_description")}
                </Alert>
            )}
            <Flex wrap="wrap" gap="var(--cpd-space-4x)" className={styles.buttons}>
                {/* Focused first, so that a click or key press meant for the integration manager cannot invite */}
                <Button kind="secondary" size="lg" onClick={vm.cancel} autoFocus>
                    {_t("action|cancel")}
                </Button>
                <Button kind="primary" size="lg" onClick={vm.invite}>
                    {sharesHistory ? _t("integration_manager|invite_and_share_history") : _t("action|invite")}
                </Button>
            </Flex>
        </Flex>
    );
}
