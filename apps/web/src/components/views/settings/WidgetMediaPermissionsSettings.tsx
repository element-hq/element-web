/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useCallback, useEffect, useId, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";
import { Button } from "@vector-im/compound-web";
import {
    ChevronDownIcon,
    ChevronUpIcon,
    MicOnIcon,
    VideoCallIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import { _t } from "../../../languageHandler";
import PlatformPeg from "../../../PlatformPeg";
import Field from "../elements/Field";
import AccessibleButton from "../elements/AccessibleButton";
import { SettingsSection } from "./shared/SettingsSection";
import { SettingsSubsectionText } from "./shared/SettingsSubsection";
import {
    getDisplayHost,
    type WidgetMediaPermission,
    type WidgetMediaPermissionDecisions,
} from "../../../widgets/WidgetMediaPermissions";

type Choice = "ask" | "allow" | "block";

function toChoice(allowed: boolean | undefined): Choice {
    if (allowed === undefined) return "ask";
    return allowed ? "allow" : "block";
}

function fromChoice(choice: Choice): boolean | null {
    if (choice === "ask") return null;
    return choice === "allow";
}

interface PermissionRowProps {
    icon: ReactNode;
    label: string;
    value: Choice;
    onChange: (choice: Choice) => void;
}

/** One device's saved answer, with a dropdown to change it */
function PermissionRow({ icon, label, value, onChange }: PermissionRowProps): JSX.Element {
    const id = useId();
    return (
        <div className="mx_WidgetMediaPermissionsSettings_permission">
            {icon}
            <label htmlFor={id}>{label}</label>
            <Field id={id} element="select" value={value} onChange={(e) => onChange(e.target.value as Choice)}>
                <option value="ask">{_t("settings|security|widget_media_permissions_ask")}</option>
                <option value="allow">{_t("settings|security|widget_media_permissions_allow")}</option>
                <option value="block">{_t("settings|security|widget_media_permissions_block")}</option>
            </Field>
        </div>
    );
}

interface OriginPermissionsProps {
    origin: string;
    decisions: WidgetMediaPermissionDecisions;
    onChange: (permissions: WidgetMediaPermission[], allowed: boolean | null) => void;
}

/** A collapsible entry for one origin's saved answers */
function OriginPermissions({ origin, decisions, onChange }: OriginPermissionsProps): JSX.Element {
    const [expanded, setExpanded] = useState(false);
    const contentId = useId();
    const Chevron = expanded ? ChevronUpIcon : ChevronDownIcon;

    return (
        <div className="mx_WidgetMediaPermissionsSettings_entry">
            <AccessibleButton
                className="mx_WidgetMediaPermissionsSettings_header"
                onClick={() => setExpanded(!expanded)}
                aria-expanded={expanded}
                aria-controls={contentId}
            >
                <span className="mx_WidgetMediaPermissionsSettings_name">{getDisplayHost(origin)}</span>
                <Chevron className="mx_WidgetMediaPermissionsSettings_chevron" />
            </AccessibleButton>
            {expanded && (
                <div id={contentId} className="mx_WidgetMediaPermissionsSettings_permissions">
                    <PermissionRow
                        icon={<VideoCallIcon />}
                        label={_t("common|camera")}
                        value={toChoice(decisions.camera)}
                        onChange={(choice) => onChange(["camera"], fromChoice(choice))}
                    />
                    <PermissionRow
                        icon={<MicOnIcon />}
                        label={_t("common|microphone")}
                        value={toChoice(decisions.microphone)}
                        onChange={(choice) => onChange(["microphone"], fromChoice(choice))}
                    />
                    <Button kind="secondary" size="md" onClick={() => onChange(["camera", "microphone"], null)}>
                        {_t("settings|security|widget_media_permissions_reset")}
                    </Button>
                </div>
            )}
        </div>
    );
}

/**
 * Lists the origins the user has always allowed or never allowed to use the camera and microphone from
 * widgets, and lets them change or forget those answers. Only for platforms where
 * {@link BasePlatform.supportsWidgetMediaPermissions} is true.
 */
export function WidgetMediaPermissionsSettings(): JSX.Element {
    const [permissions, setPermissions] = useState<Record<string, WidgetMediaPermissionDecisions>>({});

    const refresh = useCallback(async (): Promise<void> => {
        setPermissions((await PlatformPeg.get()?.getWidgetMediaPermissions()) ?? {});
    }, []);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const setPermission = useCallback(
        async (origin: string, permissions: WidgetMediaPermission[], allowed: boolean | null): Promise<void> => {
            try {
                for (const permission of permissions) {
                    await PlatformPeg.get()?.setWidgetMediaPermission(origin, permission, allowed);
                }
            } catch (e) {
                logger.error("Failed to change widget media permission", e);
            }
            await refresh();
        },
        [refresh],
    );

    // Sorted by what is shown, so the list reads alphabetically
    const origins = Object.keys(permissions).sort((a, b) => getDisplayHost(a).localeCompare(getDisplayHost(b)));

    return (
        <SettingsSection
            className="mx_WidgetMediaPermissionsSettings"
            heading={_t("settings|security|widget_media_permissions_section")}
        >
            {origins.length === 0 && (
                <SettingsSubsectionText>
                    {_t("settings|security|widget_media_permissions_empty")}
                </SettingsSubsectionText>
            )}
            {origins.map((origin) => (
                <OriginPermissions
                    key={origin}
                    origin={origin}
                    decisions={permissions[origin]}
                    onChange={(permissions, allowed) => void setPermission(origin, permissions, allowed)}
                />
            ))}
        </SettingsSection>
    );
}
