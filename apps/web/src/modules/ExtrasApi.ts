/*
Copyright 2026 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { createElement, Fragment, type JSX, useState } from "react";
import {
    type SpacePanelItemProps,
    type ExtrasApi,
    type RoomHeaderButtonsCallback,
    type RoomBannerCallback,
    type RoomSettingsSecurityCallback,
    type AppSettingsSecurityCallback,
} from "@element-hq/element-web-module-api";
import { TypedEventEmitter } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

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

    public addRoomSettingsSecurityCallback(cb: RoomSettingsSecurityCallback): void {
        this.roomSettingsSecurityCallbacks.push(cb);
    }

    public addAppSettingsSecurityCallback(cb: AppSettingsSecurityCallback): void {
        this.appSettingsSecurityCallbacks.push(cb);
    }
}

/**
 * Call each of the callbacks registered by modules and collect what they render.
 * A callback that throws is logged and skipped, so that a failing module doesn't break the UI around it.
 * @param callbacks - The callbacks to call.
 * @param args - The arguments to pass to each callback.
 * @returns The rendered elements, leaving out callbacks that have nothing to render.
 */
export function renderModuleCallbacks<Args extends unknown[]>(
    callbacks: ((...args: Args) => JSX.Element | undefined)[],
    ...args: Args
): JSX.Element[] {
    return callbacks.flatMap((cb, index) => {
        try {
            const element = cb(...args);
            // Callbacks are only ever appended, so the index identifies the callback even when others render nothing.
            return element ? [createElement(Fragment, { key: index }, element)] : [];
        } catch (ex) {
            logger.warn("Module callback failed to render", ex);
            return [];
        }
    });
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
