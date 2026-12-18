/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import path from "node:path";
import { fileURLToPath } from "node:url";
import { AbstractStartedContainer, GenericContainer, type StartedTestContainer, Wait } from "testcontainers";

import { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_HOST } from "./livekit";

// Pinned by digest so upstream cannot break our tests; Renovate keeps it updated (see .github/renovate.json).
const DOCKER_IMAGE =
    "ghcr.io/element-hq/lk-jwt-service:0.11.0@sha256:72fe4465669c0cd5ebd2ade5466f6d03737543b370fc9978c80088009765f037";

const PORT = 8080;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * The application service registration of the service. The homeserver has to load the same file
 * (`app_service_config_files` in Synapse) because both sides read their tokens from it.
 */
export const LIVEKIT_JWT_SERVICE_REGISTRATION_FILE = path.join(
    __dirname,
    "res",
    "matrix-rtc",
    "lk-jwt-service-registration.yaml",
);

/** Network alias of the service. Has to match the `proxy_url` in the registration file. */
export const LIVEKIT_JWT_SERVICE_ALIAS = "lk-jwt-service";

/** Where the registration file is placed inside the service's container. */
const REGISTRATION_TARGET = "/etc/lk-jwt-service/registration.yaml";

export interface LiveKitJwtServiceOptions {
    /** WebSocket URL of the SFU, handed out to clients and used by the service itself. */
    livekitUrl: string;
    /** The homeserver's `server_name`; also its network alias so the federation API resolves to it. */
    homeserverServerName: string;
    /** Client-Server API base URL of the homeserver as reachable from inside the docker network. */
    homeserverInternalUrl: string;
}

/**
 * A MatrixRTC authorisation service (lk-jwt-service) testcontainer.
 *
 * The service only runs as an application service of one homeserver, which has to load
 * {@link LIVEKIT_JWT_SERVICE_REGISTRATION_FILE} and enable MSC4502 and MSC4512.
 *
 * On its legacy endpoints the service validates OpenID tokens over the homeserver's federation API, which is
 * HTTPS-only, so the homeserver needs a TLS federation listener; certificate verification is switched off here.
 */
export class LiveKitJwtServiceContainer extends GenericContainer {
    public constructor(opts: LiveKitJwtServiceOptions) {
        super(DOCKER_IMAGE);

        this.withEnvironment({
            LIVEKIT_URL: opts.livekitUrl,
            LIVEKIT_KEY: LIVEKIT_API_KEY,
            LIVEKIT_SECRET: LIVEKIT_API_SECRET,
            LIVEKIT_HS_SERVER_NAME: opts.homeserverServerName,
            LIVEKIT_AS_REGISTRATION_FILE: REGISTRATION_TARGET,
            LIVEKIT_INSECURE_SKIP_VERIFY_TLS: "YES_I_KNOW_WHAT_I_AM_DOING",
            // Used for delayed-leave delegation calls; skips .well-known discovery for our server name.
            LIVEKIT_CS_API_URL_OVERRIDES: `${opts.homeserverServerName}=${opts.homeserverInternalUrl}`,
        })
            // Makes the browser-facing SFU hostname resolve to the docker host from inside this container too.
            .withExtraHosts([{ host: LIVEKIT_HOST, ipAddress: "host-gateway" }])
            .withCopyFilesToContainer([{ source: LIVEKIT_JWT_SERVICE_REGISTRATION_FILE, target: REGISTRATION_TARGET }])
            .withExposedPorts(PORT)
            .withNetworkAliases(LIVEKIT_JWT_SERVICE_ALIAS)
            .withWaitStrategy(Wait.forHttp("/healthz", PORT));
    }

    public override async start(): Promise<StartedLiveKitJwtServiceContainer> {
        return new StartedLiveKitJwtServiceContainer(await super.start());
    }
}

export class StartedLiveKitJwtServiceContainer extends AbstractStartedContainer {
    public constructor(container: StartedTestContainer) {
        super(container);
    }

    /** Base URL of the service as reachable from the browser (`livekit_service_url`). */
    public get baseUrl(): string {
        return `http://localhost:${this.getMappedPort(PORT)}`;
    }
}
