/*
Copyright 2026 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type JSX, useState } from "react";
import {
    type SpacePanelItemProps,
    type ExtrasApi,
    type RoomHeaderButtonsCallback,
    type RoomBannerCallback,
    type EventContentTransformCallback,
    type RoomSettingsSecurityCallback,
    type AppSettingsSecurityCallback,
} from "@element-hq/element-web-module-api";
import { TypedEventEmitter } from "matrix-js-sdk/src/matrix";

import { useTypedEventEmitter } from "../hooks/useEventEmitter";

export interface ModuleSpacePanelItem extends SpacePanelItemProps {
    spaceKey: string;
}

enum ExtrasApiEvent {
    SpacePanelItemsChanged = "SpacePanelItemsChanged",
}

interface EmittedEvents {
    [ExtrasApiEvent.SpacePanelItemsChanged]: () => void;
}

export class ElementWebExtrasApi extends TypedEventEmitter<keyof EmittedEvents, EmittedEvents> implements ExtrasApi {
    public spacePanelItems = new Map<string, SpacePanelItemProps>();
    public visibleRoomBySpaceKey = new Map<string, () => string[]>();
    public roomHeaderButtonsCallbacks: RoomHeaderButtonsCallback[] = [];
    public creditsAttributions = new Map<string, () => JSX.Element>();
    public roomBannerCallbacks: RoomBannerCallback[] = [];
    public eventContentTransformCallbacks: EventContentTransformCallback[] = [];
    public encryptedEnvelopeTransformCallbacks: EventContentTransformCallback[] = [];
    public roomSettingsSecurityCallbacks: RoomSettingsSecurityCallback[] = [];
    public appSettingsSecurityCallbacks: AppSettingsSecurityCallback[] = [];

    public setSpacePanelItem(spacekey: string, item: SpacePanelItemProps): void {
        this.spacePanelItems.set(spacekey, item);
        this.emit(ExtrasApiEvent.SpacePanelItemsChanged);
    }

    public getVisibleRoomBySpaceKey(spaceKey: string, cb: () => string[]): void {
        this.visibleRoomBySpaceKey.set(spaceKey, cb);
    }

    public addRoomHeaderButtonCallback(cb: RoomHeaderButtonsCallback): void {
        this.roomHeaderButtonsCallbacks.push(cb);
    }

    public setCreditsAttribution(attributionId: string, render: () => JSX.Element): void {
        this.creditsAttributions.set(attributionId, render);
    }

    public addRoomBannerCallback(cb: RoomBannerCallback): void {
        this.roomBannerCallbacks.push(cb);
    }

    public addEventContentTransformCallback(cb: EventContentTransformCallback): void {
        this.eventContentTransformCallbacks.push(cb);
    }

    public addEncryptedEnvelopeTransformCallback(cb: EventContentTransformCallback): void {
        this.encryptedEnvelopeTransformCallbacks.push(cb);
    }

    public addRoomSettingsSecurityCallback(cb: RoomSettingsSecurityCallback): void {
        this.roomSettingsSecurityCallbacks.push(cb);
    }

    public addAppSettingsSecurityCallback(cb: AppSettingsSecurityCallback): void {
        this.appSettingsSecurityCallbacks.push(cb);
    }
}

export function useModuleSpacePanelItems(api: ElementWebExtrasApi): ModuleSpacePanelItem[] {
    const getItems = (): ModuleSpacePanelItem[] => {
        return Array.from(api.spacePanelItems.entries()).map(([spaceKey, item]) => ({
            spaceKey,
            ...item,
        }));
    };

    const [items, setItems] = useState<ModuleSpacePanelItem[]>(getItems);

    useTypedEventEmitter(api, ExtrasApiEvent.SpacePanelItemsChanged, () => {
        setItems(getItems());
    });

    return items;
}
