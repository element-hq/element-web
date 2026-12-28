/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, useId } from "react";
import {
    Button,
    CheckboxInput,
    HelpMessage,
    InlineField,
    Label,
    Root,
    SettingsToggleInput,
    Text,
} from "@vector-im/compound-web";

import styles from "./WidgetCapabilitiesPromptView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { Flex } from "../../core/utils/Flex";
import { useI18n } from "../../core/i18n/i18nContext";
import { type TranslatedString } from "../../core/i18n/i18n";

/** A capability requested by a widget, as shown in the prompt. */
export interface WidgetCapabilitiesPromptCapability {
    /** The raw capability string, used to identify the capability. */
    id: string;
    /** What the capability lets the widget do. */
    label: TranslatedString;
    /** Extra detail about the capability, if any. */
    description?: TranslatedString;
    /** Whether the user is approving this capability. */
    approved: boolean;
}

/** Snapshot data for the widget capabilities prompt. */
export interface WidgetCapabilitiesPromptViewSnapshot {
    /** The capabilities the widget is requesting, in display order. */
    capabilities: WidgetCapabilitiesPromptCapability[];
    /** Whether to remember the user's choice for this widget. */
    rememberSelection: boolean;
    /** Replaces the default text introducing the list of capabilities. */
    intro?: TranslatedString;
    /** Replaces the default label of the toggle to remember the user's choice. */
    rememberLabel?: string;
}

/** User actions emitted by the widget capabilities prompt. */
export interface WidgetCapabilitiesPromptViewActions {
    /** Invoked when the user ticks or unticks a capability. */
    toggleCapability: (id: string) => void;
    /** Invoked when the user changes whether to remember their choice. */
    setRememberSelection: (remember: boolean) => void;
    /** Invoked when the user approves the ticked capabilities. */
    approve: () => void;
    /** Invoked when the user declines every capability. */
    declineAll: () => void;
}

/** View model contract for the widget capabilities prompt. */
export type WidgetCapabilitiesPromptViewModel = ViewModel<
    WidgetCapabilitiesPromptViewSnapshot,
    WidgetCapabilitiesPromptViewActions
>;

interface WidgetCapabilitiesPromptViewProps {
    /**
     * The view model for the widget capabilities prompt.
     */
    vm: WidgetCapabilitiesPromptViewModel;
}

/**
 * Asks the user which of a widget's requested capabilities to approve, and whether to remember the choice.
 *
 * @example
 * ```tsx
 * <WidgetCapabilitiesPromptView vm={widgetCapabilitiesPromptViewModel} />
 * ```
 */
export function WidgetCapabilitiesPromptView({ vm }: Readonly<WidgetCapabilitiesPromptViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { capabilities, rememberSelection, intro, rememberLabel } = useViewModel(vm);
    const idPrefix = useId();

    return (
        <Root
            className={styles.form}
            onSubmit={(e) => {
                e.preventDefault();
                vm.approve();
            }}
        >
            <Text size="sm" className={styles.intro}>
                {intro ?? _t("widget|capabilities_dialog|content_starting_text")}
            </Text>
            <Flex direction="column" gap="var(--cpd-space-4x)">
                {capabilities.map(({ id, label, description, approved }, index) => {
                    const inputId = `${idPrefix}-capability-${index}`;
                    const descriptionId = `${inputId}-description`;
                    return (
                        <InlineField
                            key={id}
                            name={inputId}
                            className={styles.fieldName}
                            control={
                                <CheckboxInput
                                    id={inputId}
                                    checked={approved}
                                    onChange={() => vm.toggleCapability(id)}
                                    aria-describedby={description ? descriptionId : undefined}
                                />
                            }
                        >
                            <Label htmlFor={inputId}>{label}</Label>
                            {description && <HelpMessage id={descriptionId}>{description}</HelpMessage>}
                        </InlineField>
                    );
                })}
            </Flex>
            <Flex className={styles.footer} align="center" justify="space-between" gap="var(--cpd-space-4x)">
                <SettingsToggleInput
                    name="remember-selection"
                    className={styles.fieldName}
                    checked={rememberSelection}
                    onChange={(e) => vm.setRememberSelection(e.target.checked)}
                    label={rememberLabel ?? _t("widget|capabilities_dialog|remember_selection")}
                />
                <Flex gap="var(--cpd-space-4x)">
                    <Button type="button" kind="secondary" size="md" onClick={vm.declineAll}>
                        {_t("widget|capabilities_dialog|decline_all_permission")}
                    </Button>
                    <Button type="submit" kind="primary" size="md">
                        {_t("action|approve")}
                    </Button>
                </Flex>
            </Flex>
        </Root>
    );
}
