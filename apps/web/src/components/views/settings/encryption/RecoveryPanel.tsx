/*
 * Copyright 2024 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { Button, InlineSpinner } from "@vector-im/compound-web";
import KeyIcon from "@vector-im/compound-design-tokens/assets/web/icons/key";

import { SettingsSection } from "../shared/SettingsSection";
import { _t } from "../../../../languageHandler";
import { SettingsHeader } from "../SettingsHeader";

interface RecoveryPanelProps {
    /**
     * Callback for when the user wants to set up or change their recovery key.
     *
     * @param setupNewKey - set if the user does not already have a recovery key (and has therefore clicked on
     *                      "Set up recovery" rather than "Change recovery key").
     */
    onChangeRecoveryKeyClick: (setupNewKey: boolean) => void;

    /**
     * True if we have a recovery key, false if not, and `undefined` if we are
     * still waiting for the answer.
     */
    hasRecoveryKey: boolean | undefined;
}

/**
 * This component allows the user to set up or change their recovery key.
 */
export function RecoveryPanel({ onChangeRecoveryKeyClick, hasRecoveryKey }: RecoveryPanelProps): JSX.Element {
    let content: JSX.Element;

    switch (hasRecoveryKey) {
        case undefined:
            content = <InlineSpinner aria-label={_t("common|loading")} />;
            break;
        case false:
            content = (
                <Button size="md" kind="primary" Icon={KeyIcon} onClick={() => onChangeRecoveryKeyClick(true)}>
                    {_t("encryption|create_recovery_key")}
                </Button>
            );
            break;
        case true:
            content = (
                <Button size="md" kind="secondary" Icon={KeyIcon} onClick={() => onChangeRecoveryKeyClick(false)}>
                    {_t("settings|encryption|recovery|change_recovery_key")}
                </Button>
            );
    }

    return (
        <SettingsSection
            legacy={false}
            heading={
                <SettingsHeader
                    hasRecommendedTag={hasRecoveryKey === false}
                    label={_t("settings|encryption|recovery|title")}
                />
            }
            subHeading={_t("encryption|recovery_key_description")}
            data-testid="recoveryPanel"
        >
            {content}
        </SettingsSection>
    );
}
