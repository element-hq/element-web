/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/
import {
    type StoresApi as IStoresApi,
    type RoomListStoreApi as IRoomListStore,
    type SettingsStoreApi as ISettingsStore,
    type SettingsLevel as ISettingsLevel,
    type Room,
    Watchable,
    type Setting,
} from "@element-hq/element-web-module-api";

import type RoomListStoreV3 from "../stores/room-list-v3/RoomListStoreV3";
import { RoomListStoreV3Event } from "../stores/room-list-v3/RoomListStoreV3Event";
import { Room as ModuleRoom } from "./models/Room";
import SettingsStore from "../settings/SettingsStore";
import type { SettingLevel } from "../settings/SettingLevel";

export class RoomListStoreApi implements IRoomListStore {
    private rls?: RoomListStoreV3;
    public readonly moduleLoadPromise: Promise<void>;

    public constructor() {
        this.moduleLoadPromise = this.init();
    }

    /**
     * Load the SDK context through a dynamic import. The module API is imported by components which the
     * context's stores import in turn, so a static import would form an import cycle.
     */
    private async init(): Promise<void> {
        const { SDKContextClass } = await import("../contexts/SDKContextClass");
        this.rls = SDKContextClass.instance.roomListStore;
    }

    public getRooms(): RoomsWatchable {
        return new RoomsWatchable(this.roomListStore);
    }

    private get roomListStore(): RoomListStoreV3 {
        if (!this.rls) {
            throw new Error("rls is undefined, did you forget to await waitForReady()?");
        }
        return this.rls;
    }

    public async waitForReady(): Promise<void> {
        // Wait for the module to load first
        await this.moduleLoadPromise;

        // Check if RLS is already loaded
        if (!this.roomListStore.isLoadingRooms) return;

        // Await a promise that resolves when RLS has loaded
        const { promise, resolve } = Promise.withResolvers<void>();
        this.roomListStore.once(RoomListStoreV3Event.ListsLoaded, resolve);
        await promise;
    }
}

class RoomsWatchable extends Watchable<Room[]> {
    public constructor(private readonly rls: RoomListStoreV3) {
        super(rls.getSortedRooms().map((sdkRoom) => new ModuleRoom(sdkRoom)));
    }

    private onRlsUpdate = (): void => {
        const sdkRooms = this.rls.getSortedRooms();
        if (
            sdkRooms.length === this.value.length &&
            sdkRooms.every((room, index) => room.roomId === this.value[index].id)
        ) {
            return;
        }

        this.value = sdkRooms.map((sdkRoom) => new ModuleRoom(sdkRoom));
    };

    protected onFirstWatch(): void {
        this.rls.on(RoomListStoreV3Event.ListsUpdate, this.onRlsUpdate);
        this.onRlsUpdate();
    }

    protected onLastWatch(): void {
        this.rls.off(RoomListStoreV3Event.ListsUpdate, this.onRlsUpdate);
    }
}

export class StoresApi implements IStoresApi {
    private roomListStoreApi?: IRoomListStore;

    public get roomListStore(): IRoomListStore {
        if (!this.roomListStoreApi) {
            this.roomListStoreApi = new RoomListStoreApi();
        }
        return this.roomListStoreApi;
    }

    public settingsStore = new SettingsStoreApi();
}

export class SettingsStoreApi implements ISettingsStore {
    public getValue = (settingName: string): Watchable<unknown> => {
        return new SettingsWatchable(settingName);
    };

    public setValue = (settingName: string, level: ISettingsLevel, value: unknown): Promise<void> => {
        //@ts-expect-error: settingsName is strictly typed but we want relaxed type here.
        return SettingsStore.setValue(settingName, null, level, value);
    };

    public registerSettings = (settings: Setting<unknown>[]): void => {
        for (const setting of settings) {
            SettingsStore.registerSetting(setting.name, setting.info);
        }
    };
}

export class SettingsWatchable extends Watchable<unknown> {
    private watcherReference?: string;

    public constructor(private readonly settingName: string) {
        //@ts-expect-error: settingsName is strictly typed but we want relaxed type here.
        super(SettingsStore.getValue(settingName));
    }

    private onSettingUpdate = (
        settingsName: string,
        roomId: string | null,
        atLevel: SettingLevel,
        newValAtLevel: unknown,
        newVal: unknown,
    ): void => {
        // This only needs to checks atLevel when we add a getValueAtLevel to the API
        this.value = newVal;
    };

    protected onFirstWatch(): void {
        //@ts-expect-error: settingsName is strictly typed but we want relaxed type here.
        this.watcherReference = SettingsStore.watchSetting(this.settingName, null, this.onSettingUpdate);
    }

    protected onLastWatch(): void {
        if (this.watcherReference) SettingsStore.unwatchSetting(this.watcherReference);
    }
}
