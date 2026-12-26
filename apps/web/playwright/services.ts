/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { test as base } from "@element-hq/element-web-playwright-common";
import {
    type Services as BaseServices,
    type WorkerOptions as BaseWorkerOptions,
} from "@element-hq/element-web-playwright-common/lib/fixtures";

import { type OAuthServer } from "./plugins/oauth_server";
import { SynapseContainer } from "./testcontainers/synapse";
import { startMatrixRTCBackend, type StartedMatrixRTCBackend } from "./testcontainers/matrix-rtc";

export interface Services extends BaseServices {
    // Set in legacyOAuthHomeserver only
    oAuthServer?: OAuthServer;
    /**
     * The started MatrixRTC backend (LiveKit SFU + lk-jwt-service) for the worker.
     * Only set when the `matrixRTC` option is on.
     */
    matrixRTCBackend?: StartedMatrixRTCBackend;
}

export interface WorkerOptions extends BaseWorkerOptions {
    /**
     * Start a real MatrixRTC backend (LiveKit SFU + lk-jwt-service) and configure Synapse to announce it,
     * so that Element Call can hold real calls with media.
     */
    matrixRTC: boolean;
}

export const test = base.extend<{}, Services & WorkerOptions>({
    matrixRTC: [false, { option: true, scope: "worker" }],
    matrixRTCBackend: [
        async ({ matrixRTC, network, logger }, use) => {
            if (!matrixRTC) {
                await use(undefined);
                return;
            }
            const backend = await startMatrixRTCBackend(network, logger);
            await use(backend);
            await backend.stop();
        },
        { scope: "worker" },
    ],
    _homeserver: [
        async ({ matrixRTCBackend }, use) => {
            const container = new SynapseContainer();

            if (matrixRTCBackend) {
                container
                    .withConfig(matrixRTCBackend.synapseConfig)
                    .withCopyFilesToContainer(matrixRTCBackend.synapseFiles);
            }

            await use(container);
        },
        { scope: "worker" },
    ],
});
