/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/
import type { ClientApi as IClientApi, EventContentTransformCallback, Room } from "@element-hq/element-web-module-api";
import type { MatrixClient } from "matrix-js-sdk/src/matrix";
import { Room as ModuleRoom } from "./models/Room";
import { AccountDataApi } from "./AccountDataApi";
import { ToDeviceApi } from "./ToDeviceApi";
import { MatrixClientPeg } from "../MatrixClientPeg";
import { ClientCreationManagementApi } from "./ClientCreationManagementApi.ts";
import type { MatrixDispatcher } from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import type { ActionPayload } from "../dispatcher/payloads";
import type { OnLoggedInPayload } from "../dispatcher/payloads/OnLoggedInPayload";
import { ClientRequestApi } from "./ClientRequestApi.ts";
import { EventContentTransforms } from "./EventContentTransforms.ts";

export class ClientApi implements IClientApi {
    public readonly accountData = new AccountDataApi();
    public readonly creationManagement = new ClientCreationManagementApi();
    public readonly toDevice = new ToDeviceApi(null);

    private readonly contentTransforms = new EventContentTransforms((client, transform) =>
        client.registerEventContentTransform(transform),
    );
    private readonly encryptedContentTransforms = new EventContentTransforms((client, transform) =>
        client.registerEncryptedEventContentTransform(transform),
    );

    // Resolves when the client next starts; replaced on logout so later callers wait for the next start.
    private clientStarted = Promise.withResolvers<void>();

    public constructor(dispatcher: MatrixDispatcher) {
        dispatcher.register(this.onAction);
    }

    public getClientRequestApi(permittedOrigins: Set<string>): ClientRequestApi {
        return new ClientRequestApi(() => MatrixClientPeg.safeGet(), permittedOrigins);
    }

    public getRoom(roomId: string): Room | null {
        const sdkRoom = MatrixClientPeg.safeGet().getRoom(roomId);
        if (sdkRoom) return new ModuleRoom(sdkRoom);
        return null;
    }

    public waitForClientStarted(): Promise<void> {
        return this.clientStarted.promise;
    }

    public registerEventContentTransform(transform: EventContentTransformCallback): () => void {
        return this.contentTransforms.register(transform);
    }

    public registerEncryptedEventContentTransform(transform: EventContentTransformCallback): () => void {
        return this.encryptedContentTransforms.register(transform);
    }

    private setClient(client: MatrixClient | null): void {
        this.toDevice.setClient(client);
        this.contentTransforms.setClient(client);
        this.encryptedContentTransforms.setClient(client);
    }

    private readonly onAction = (payload: ActionPayload): void => {
        if (payload.action === Action.ClientStarted) {
            this.clientStarted.resolve();
        } else if (payload.action === Action.OnLoggedOut) {
            this.setClient(null);
            this.clientStarted = Promise.withResolvers<void>();
        } else if (payload.action === Action.OnLoggedIn) {
            this.setClient((payload as OnLoggedInPayload).client);
        }
    };
}
