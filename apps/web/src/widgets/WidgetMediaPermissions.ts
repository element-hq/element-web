/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { WidgetKind } from "matrix-widget-api";

import Modal from "../Modal";
import { _t } from "../languageHandler";
import { MatrixClientPeg } from "../MatrixClientPeg";
import { WidgetCapabilitiesPromptDialog } from "../components/views/dialogs/WidgetCapabilitiesPromptDialog";
import { type TranslatedCapabilityText } from "./CapabilityText";

/** A device a widget can ask Element Desktop to use */
export type WidgetMediaPermission = "camera" | "microphone";

/** Saved answers for one origin: true means always allow, false never allow, and a missing entry means ask */
export type WidgetMediaPermissionDecisions = Partial<Record<WidgetMediaPermission, boolean>>;

/** Sent by Element Desktop when a widget tries to use the camera or microphone */
export interface WidgetMediaPermissionRequest {
    id: string;
    /** The origin of the frame which asked, which is what any saved answer applies to */
    origin: string;
    permissions: WidgetMediaPermission[];
}

/**
 * The user's answer, sent back to Element Desktop. Permissions not in `approved` were refused, and
 * `remember` saves the answers for the origin. Undefined means the prompt was closed without an answer.
 */
export type WidgetMediaPermissionResult = { approved: WidgetMediaPermission[]; remember: boolean } | undefined;

function getPermissionText(permission: string): TranslatedCapabilityText {
    return {
        primary: permission === "camera" ? _t("widget|capability|use_camera") : _t("widget|capability|use_microphone"),
    };
}

/** The origin without its scheme, e.g. `widget.example.org`, as browsers show it in permission prompts */
export function getDisplayHost(origin: string): string {
    try {
        return new URL(origin).host || origin;
    } catch {
        return origin;
    }
}

/**
 * Ask the user whether a widget may use the camera and microphone, using the widget capabilities dialog.
 * Like a browser, the dialog names the origin rather than a widget, because every frame from that origin
 * shares the answer.
 */
export async function promptForWidgetMediaPermissions(
    request: WidgetMediaPermissionRequest,
): Promise<WidgetMediaPermissionResult> {
    const { finished } = Modal.createDialog(WidgetCapabilitiesPromptDialog, {
        requestedCapabilities: new Set(request.permissions),
        widgetKind: WidgetKind.Room,
        client: MatrixClientPeg.safeGet(),
        description: _t("widget|media_permissions_dialog|description", { host: getDisplayHost(request.origin) }),
        getCapabilityText: getPermissionText,
        rememberLabel: _t("widget|media_permissions_dialog|remember"),
    });
    const [result] = await finished;
    if (!result) return undefined;
    return {
        approved: request.permissions.filter((permission) => result.approved.includes(permission)),
        remember: result.remember,
    };
}
