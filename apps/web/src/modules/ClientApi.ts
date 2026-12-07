/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/
import type { ClientApi as IClientApi, Room } from "@element-hq/element-web-module-api";
import { Room as ModuleRoom } from "./models/Room";
import { AccountDataApi } from "./AccountDataApi";
import { ToDeviceApi } from "./ToDeviceApi";
import { MatrixClientPeg } from "../MatrixClientPeg";
import { ClientCreationManagementApi } from "./ClientCreationManagementApi.ts";
import type { MatrixDispatcher } from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import type { ActionPayload } from "../dispatcher/payloads";
import type { OnLoggedInPayload } from "../dispatcher/payloads/OnLoggedInPayload";

export class ClientApi implements IClientApi {
    public readonly accountData = new AccountDataApi();
    public readonly creationManagement = new ClientCreationManagementApi();
    public readonly toDevice = new ToDeviceApi(null);

    // Resolves when the client next starts; replaced on logout so later callers wait for the next start.
    private clientStarted = Promise.withResolvers<void>();

    public constructor(dispatcher: MatrixDispatcher) {
        dispatcher.register(this.onAction);
    }

    public doAuthenticatedRequest = async (resource: URL | string, init?: RequestInit): Promise<Response> => {
        const client = MatrixClientPeg.safeGet();
        // Compare origins rather than string prefixes so that e.g. `https://matrix.org.evil.com` doesn't match.
        // Relative URLs resolve against Element's own origin, as fetch would.
        if (new URL(resource, document.baseURI).origin !== new URL(client.getHomeserverUrl()).origin) {
            throw new Error("Request is not to the homeserver. Refusing to make request");
        }
        return this.doUnsafeAuthenticatedRequest(resource, init);
    };

    public doUnsafeAuthenticatedRequest = async (resource: URL | string, init?: RequestInit): Promise<Response> => {
        return MatrixClientPeg.safeGet().http.authedFetch(resource, init);
    };

    public getRoom(roomId: string): Room | null {
        const sdkRoom = MatrixClientPeg.safeGet().getRoom(roomId);
        if (sdkRoom) return new ModuleRoom(sdkRoom);
        return null;
    }

    public waitForClientStarted(): Promise<void> {
        return this.clientStarted.promise;
    }

    private readonly onAction = (payload: ActionPayload): void => {
        if (payload.action === Action.ClientStarted) {
            this.clientStarted.resolve();
        } else if (payload.action === Action.OnLoggedOut) {
            this.toDevice.setClient(null);
            this.clientStarted = Promise.withResolvers<void>();
        } else if (payload.action === Action.OnLoggedIn) {
            this.toDevice.setClient((payload as OnLoggedInPayload).client);
        }
    };
}
