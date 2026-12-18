/*
 * Copyright 2024 New Vector Ltd.
 * Copyright 2020 The Matrix.org Foundation C.I.C.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type Capability, type IWidget, Widget, WidgetKind } from "matrix-widget-api";
import { TypedEventEmitter } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";
import { toWidgetDescriptor } from "../../modules/WidgetLifecycleApi";
import { WidgetType } from "../../widgets/WidgetType";
import { type SDKContextClass } from "../../contexts/SDKContextClass";
import { type ElementWidget } from "./WidgetMessaging";

export enum OIDCState {
    Allowed, // user has set the remembered value as allowed
    Denied, // user has set the remembered value as disallowed
    Unknown, // user has not set a remembered value
}

export enum WidgetPermissionStoreEvent {
    /** Emitted when permission for a widget to load was granted or revoked. */
    LoadPermissionChanged = "load_permission_changed",
}

type EventHandlerMap = {
    [WidgetPermissionStoreEvent.LoadPermissionChanged]: () => void;
};

/**
 * Whether a widget is one of Element's own widget objects, which know the definition they were made from.
 * This is not checked using `instanceof`, as importing the class here would import most of the app into this store.
 */
function isElementWidget(widget: Widget): widget is ElementWidget {
    return "rawDefinition" in widget && "definitionData" in widget;
}

// Prefixes of the localStorage keys the approvals are remembered under
const LOAD_KEY_PREFIX = "mx_widget_load_";
const OPENID_KEY_PREFIX = "mx_widget_openid_";
const CAPABILITIES_KEY_PREFIX = "mx_widget_capabilities_";

/**
 * What is remembered about the capabilities of a widget.
 * This is an object rather than a list so that more can be remembered later without moving what is already stored.
 */
interface RememberedCapabilities {
    /** The capabilities the user approved. */
    approved: Capability[];
}

/**
 * Decides what widgets are permitted to do, and remembers the approvals the user gave them: to load, to verify the
 * user's identity with OpenID, and the capabilities they were granted.
 *
 * Approvals are only ever remembered on this device. Anything the homeserver could write, such as account data or
 * who a widget claims to have been added by, is not trusted.
 *
 * Approvals are remembered for where the widget is used and the URL it loads, never for its ID, as widget IDs are
 * picked by whoever adds the widget.
 */
export class WidgetPermissionStore extends TypedEventEmitter<WidgetPermissionStoreEvent, EventHandlerMap> {
    // Definitions of widgets this client made itself without them being read from the homeserver.
    // Shared by every instance of the store, as what made a definition is a fact about that object.
    private static readonly trustedDefinitions = new WeakSet<IWidget>();

    public constructor(private readonly context: SDKContextClass) {
        super();
        // Every widget tile on screen listens for changes
        this.setMaxListeners(100);
    }

    // TODO (all functions here): Merge widgetKind with the widget definition

    /**
     * Gets the URL the user approves a widget for: its URL filled in with the data in its definition.
     *
     * The data is filled in because it can change what the widget loads, e.g. the server a Jitsi widget sends the
     * user's identity to. Values Element adds itself, such as the theme, are left out so that approvals survive the
     * user changing them.
     */
    public getApprovalUrl(widget: Widget, kind: WidgetKind, roomId?: string): string {
        const data = isElementWidget(widget) ? widget.definitionData : widget.rawData;
        const definition = new Widget({
            id: widget.id,
            creatorUserId: widget.creatorUserId,
            type: widget.type,
            url: widget.templateUrl,
            data,
        });
        return definition.getCompleteUrl({
            // Account widgets are approved once, for every room they are used in
            widgetRoomId: kind === WidgetKind.Account ? undefined : roomId,
            currentUserId: this.context.client?.getUserId() ?? "",
        });
    }

    /**
     * Gets the key the approvals for a widget are remembered under, or null if they cannot be remembered.
     */
    private packSettingKey(widget: Widget, kind: WidgetKind, roomId?: string): string | null {
        const userId = this.context.client?.getUserId();
        let location: string | null | undefined = roomId;
        if (kind === WidgetKind.Account) {
            location = userId;
        } else if (kind === WidgetKind.Modal) {
            if (!userId) return null;
            // Prefixed to guarantee differentiation from whatever spawned it. The room is included as the widget may
            // be given access to data within it.
            location = `*MODAL*-${userId}::${roomId ?? ""}`;
        }
        if (!location) return null;

        return encodeURIComponent(`${location}::${this.getApprovalUrl(widget, kind, roomId)}`);
    }

    /**
     * Marks a widget definition which this client made up itself, e.g. for a call, as permitted to load.
     * This is not remembered, and only applies to the very object given.
     */
    public static trustDefinition(definition: IWidget): void {
        WidgetPermissionStore.trustedDefinitions.add(definition);
    }

    /**
     * Whether a widget definition is one which this client made up itself, going by {@link trustDefinition}.
     */
    public static isTrustedDefinition(definition: IWidget): boolean {
        return WidgetPermissionStore.trustedDefinitions.has(definition);
    }

    /**
     * Remembers that the user added a widget themselves, using this client, so need not be asked to load it.
     * @param definition - the definition of the widget, as sent to the room or the user's account
     * @param roomId - the room the widget is added to, or undefined if it is added to the user's account
     */
    public markCreatedLocally(definition: Pick<IWidget, "id" | "type" | "url" | "data">, roomId?: string): void {
        try {
            // Who created the widget does not matter for what is remembered, but a widget must have a creator
            const creatorUserId = this.context.client?.getUserId() ?? "";
            // Jitsi widgets, which load another URL than the one in their definition, need no permission to load
            const widget = new Widget({ ...definition, creatorUserId });
            this.grantLoadPermission(widget, roomId ? WidgetKind.Room : WidgetKind.Account, roomId);
        } catch (e) {
            // Not a widget which can be loaded, so there is nothing to remember
            logger.warn("Unable to remember widget as added by this client", e);
        }
    }

    /**
     * Whether the user allowed a widget to load, and asked for that to be remembered.
     */
    public isLoadPermissionRemembered(widget: Widget, kind: WidgetKind, roomId?: string): boolean {
        const key = this.packSettingKey(widget, kind, roomId);
        return !!key && localStorage.getItem(LOAD_KEY_PREFIX + key) === "true";
    }

    /**
     * Whether a widget may load, going only by what is known on this device.
     * {@link resolveLoadPermission} additionally asks the modules.
     */
    public hasLoadPermission(widget: Widget, kind: WidgetKind, roomId?: string): boolean {
        // Jitsi widgets load a page which is part of Element, which contacts no other server until the user joins
        if (WidgetType.JITSI.matches(widget.type)) return true;
        if (isElementWidget(widget) && WidgetPermissionStore.isTrustedDefinition(widget.rawDefinition)) return true;
        return this.isLoadPermissionRemembered(widget, kind, roomId);
    }

    /**
     * Whether a widget may load, either going by what is known on this device or because a module approves of it.
     */
    public async resolveLoadPermission(widget: Widget, kind: WidgetKind, roomId?: string): Promise<boolean> {
        if (this.hasLoadPermission(widget, kind, roomId)) return true;

        try {
            // Account widgets belong to no room, even though they are shown in one
            const descriptor = toWidgetDescriptor(widget, kind === WidgetKind.Account ? undefined : roomId);
            // Imported here as the modules import most of the app, including what imports this store
            const { ModuleApi } = await import("../../modules/Api");
            return (await ModuleApi.instance.widgetLifecycle.preapprovePreload(descriptor)) === true;
        } catch (err) {
            logger.error("Module API preload approval check failed", err);
            return false;
        }
    }

    /**
     * Remembers that the user allowed a widget to load.
     */
    public grantLoadPermission(widget: Widget, kind: WidgetKind, roomId?: string): void {
        const key = this.packSettingKey(widget, kind, roomId);
        if (!key) return;
        localStorage.setItem(LOAD_KEY_PREFIX + key, "true");
        this.emit(WidgetPermissionStoreEvent.LoadPermissionChanged);
    }

    /**
     * Forgets that the user allowed a widget to load.
     */
    public revokeLoadPermission(widget: Widget, kind: WidgetKind, roomId?: string): void {
        const key = this.packSettingKey(widget, kind, roomId);
        if (!key) return;
        localStorage.removeItem(LOAD_KEY_PREFIX + key);
        this.emit(WidgetPermissionStoreEvent.LoadPermissionChanged);
    }

    /**
     * Moves an OpenID choice remembered by an older version of Element to where they are remembered now.
     *
     * Older versions remembered the choice for the widget's URL before its data was filled in. A choice to allow a
     * Jitsi widget is dropped, as that URL was the same no matter which server the identity is sent to.
     */
    private migrateLegacyOIDCState(widget: Widget, kind: WidgetKind, roomId: string | undefined, key: string): void {
        const userId = this.context.client?.getUserId();
        let location: string | null | undefined = kind === WidgetKind.Room ? roomId : userId;
        if (kind === WidgetKind.Modal) location = "*MODAL*-" + location;
        if (!location) return;
        const legacyKey = encodeURIComponent(`${location}::${widget.templateUrl}`);

        const legacy = SettingsStore.getValue("widgetOpenIDPermissions");
        const allowed = legacy?.allow?.includes(legacyKey) ?? false;
        const denied = legacy?.deny?.includes(legacyKey) ?? false;
        if (!allowed && !denied) return;

        if (denied) {
            localStorage.setItem(OPENID_KEY_PREFIX + key, "deny");
        } else if (!WidgetType.JITSI.matches(widget.type)) {
            localStorage.setItem(OPENID_KEY_PREFIX + key, "allow");
        }
        void SettingsStore.setValue("widgetOpenIDPermissions", null, SettingLevel.DEVICE, {
            allow: (legacy.allow ?? []).filter((k) => k !== legacyKey),
            deny: (legacy.deny ?? []).filter((k) => k !== legacyKey),
        });
    }

    public getOIDCState(widget: Widget, kind: WidgetKind, roomId?: string): OIDCState {
        const key = this.packSettingKey(widget, kind, roomId);
        if (!key) return OIDCState.Unknown;
        if (localStorage.getItem(OPENID_KEY_PREFIX + key) === null) {
            this.migrateLegacyOIDCState(widget, kind, roomId, key);
        }

        const value = localStorage.getItem(OPENID_KEY_PREFIX + key);
        if (value === "deny") return OIDCState.Denied;
        if (value === "allow") return OIDCState.Allowed;
        return OIDCState.Unknown;
    }

    public setOIDCState(widget: Widget, kind: WidgetKind, roomId: string | undefined, newState: OIDCState): void {
        const key = this.packSettingKey(widget, kind, roomId);
        if (!key) return;

        if (newState === OIDCState.Allowed) {
            localStorage.setItem(OPENID_KEY_PREFIX + key, "allow");
        } else if (newState === OIDCState.Denied) {
            localStorage.setItem(OPENID_KEY_PREFIX + key, "deny");
        } else {
            localStorage.removeItem(OPENID_KEY_PREFIX + key);
        }
    }

    /**
     * Gets the capabilities the user approved for a widget and asked to be remembered.
     */
    public getRememberedCapabilities(widget: Widget, kind: WidgetKind, roomId?: string): Capability[] {
        const key = this.packSettingKey(widget, kind, roomId);
        if (!key) return [];
        try {
            const remembered: Partial<RememberedCapabilities> | null = JSON.parse(
                localStorage.getItem(CAPABILITIES_KEY_PREFIX + key) ?? "null",
            );
            const approved = remembered?.approved;
            return Array.isArray(approved) ? approved.filter((cap) => typeof cap === "string") : [];
        } catch {
            return []; // not something this store wrote
        }
    }

    /**
     * Remembers the capabilities the user approved for a widget.
     * Only capabilities the user was asked about belong here, not those the widget is given without asking.
     */
    public setRememberedCapabilities(
        widget: Widget,
        kind: WidgetKind,
        roomId: string | undefined,
        capabilities: Capability[],
    ): void {
        const key = this.packSettingKey(widget, kind, roomId);
        if (!key) return;
        const remembered: RememberedCapabilities = { approved: capabilities };
        localStorage.setItem(CAPABILITIES_KEY_PREFIX + key, JSON.stringify(remembered));
    }
}
