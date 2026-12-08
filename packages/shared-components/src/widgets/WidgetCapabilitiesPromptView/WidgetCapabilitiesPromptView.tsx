/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, useId } from "react";
import {
    Badge,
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
import { _td, type TranslatedString } from "../../core/i18n/i18n";
import { CapabilityGroup } from "./CapabilityGroup";

const GROUP_HEADINGS: Record<CapabilityGroup, TranslationKey> = {
    [CapabilityGroup.RoomSettings]: _td("widget|capabilities_dialog|group_room_settings"),
    [CapabilityGroup.People]: _td("widget|capabilities_dialog|group_people"),
    [CapabilityGroup.Messages]: _td("widget|capabilities_dialog|group_messages"),
    [CapabilityGroup.Calls]: _td("widget|capabilities_dialog|group_calls"),
    [CapabilityGroup.General]: _td("widget|capabilities_dialog|group_general"),
    [CapabilityGroup.Other]: _td("widget|capabilities_dialog|group_other"),
    [CapabilityGroup.Rooms]: _td("widget|capabilities_dialog|group_rooms"),
};

/** Extra detail shown under some group headings. Each may use the `brand` variable. */
const GROUP_DESCRIPTIONS: Partial<Record<CapabilityGroup, TranslationKey>> = {
    // The risk of these is only a guess, so say so rather than let the missing "Sensitive" badges reassure.
    [CapabilityGroup.Other]: _td("widget|capabilities_dialog|group_other_description"),
};

/** A capability requested by a widget, as shown in the prompt. */
export interface WidgetCapabilitiesPromptCapability {
    /** The raw capability string, used to identify the capability. */
    id: string;
    /** What the capability lets the widget do. */
    label: TranslatedString;
    /** Extra detail about the capability, if any. */
    description?: TranslatedString;
    /** Whether the capability is high risk, which the prompt highlights. */
    highRisk?: boolean;
    /** Whether the user is approving this capability. */
    approved: boolean;
}

/** A set of related capabilities shown together under a heading. */
export interface WidgetCapabilitiesPromptGroup {
    /** Which group this is, which decides its heading. */
    id: CapabilityGroup;
    /** The capabilities in the group, in display order. */
    capabilities: WidgetCapabilitiesPromptCapability[];
}

/** Snapshot data for the widget capabilities prompt. */
export interface WidgetCapabilitiesPromptViewSnapshot {
    /** The capabilities the widget is requesting, grouped and in display order. */
    groups: WidgetCapabilitiesPromptGroup[];
    /** Whether to remember the user's choice for this widget. */
    rememberSelection: boolean;
    /** The app's name, used in the text explaining some groups. */
    brand: string;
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
    const { groups, rememberSelection, brand } = useViewModel(vm);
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
                {_t("widget|capabilities_dialog|content_starting_text")}
            </Text>
            <Flex direction="column" gap="var(--cpd-space-6x)">
                {groups.map((group, groupIndex) => {
                    const headingId = `${idPrefix}-group-${groupIndex}`;
                    const groupDescriptionId = `${headingId}-description`;
                    const groupDescription = GROUP_DESCRIPTIONS[group.id];
                    return (
                        <Flex
                            key={group.id}
                            role="group"
                            aria-labelledby={headingId}
                            aria-describedby={groupDescription ? groupDescriptionId : undefined}
                            direction="column"
                            gap="var(--cpd-space-4x)"
                        >
                            <Flex direction="column" gap="var(--cpd-space-1x)">
                                {/* The dialog title is the h1. */}
                                <Text
                                    as="h2"
                                    id={headingId}
                                    size="sm"
                                    weight="semibold"
                                    className={styles.groupHeading}
                                >
                                    {_t(GROUP_HEADINGS[group.id])}
                                </Text>
                                {groupDescription && (
                                    <Text id={groupDescriptionId} size="sm" className={styles.groupDescription}>
                                        {_t(groupDescription, { brand })}
                                    </Text>
                                )}
                            </Flex>
                            {group.capabilities.map(({ id, label, description, highRisk, approved }, index) => {
                                const inputId = `${idPrefix}-capability-${groupIndex}-${index}`;
                                const riskId = `${inputId}-risk`;
                                const descriptionId = `${inputId}-description`;
                                const describedBy = [highRisk ? riskId : null, description ? descriptionId : null]
                                    .filter(Boolean)
                                    .join(" ");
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
                                                aria-describedby={describedBy || undefined}
                                            />
                                        }
                                    >
                                        <Flex align="center" gap="var(--cpd-space-2x)" wrap="wrap">
                                            <Label htmlFor={inputId}>{label}</Label>
                                            {highRisk && (
                                                // Badge doesn't take an id, so wrap it to reference it from the checkbox.
                                                <span id={riskId}>
                                                    <Badge kind="red">
                                                        {_t("widget|capabilities_dialog|sensitive")}
                                                    </Badge>
                                                </span>
                                            )}
                                        </Flex>
                                        {description && <HelpMessage id={descriptionId}>{description}</HelpMessage>}
                                    </InlineField>
                                );
                            })}
                        </Flex>
                    );
                })}
            </Flex>
            <Flex className={styles.footer} align="center" justify="space-between" gap="var(--cpd-space-4x)">
                <SettingsToggleInput
                    name="remember-selection"
                    className={styles.fieldName}
                    checked={rememberSelection}
                    onChange={(e) => vm.setRememberSelection(e.target.checked)}
                    label={_t("widget|capabilities_dialog|remember_selection")}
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
