/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import EventEmitter from "node:events";
import { vi, type MockedObject } from "vitest";
import { Feature, ServerSupport } from "matrix-js-sdk/src/feature";
import { type MatrixClient, type Room, SyncState, User } from "matrix-js-sdk/src/matrix";
import { type PushProcessor } from "matrix-js-sdk/src/pushprocessor";

import { MatrixClientPeg } from "../../MatrixClientPeg";
import { type MethodLikeKeys, type PropertyLikeKeys } from "./@types/common";

/**
 * Mocked generic class with a real EventEmitter.
 * Useful for mocks which need event emitters.
 */
export class MockEventEmitter<T> extends EventEmitter {
    /**
     * Construct a new event emitter with additional properties/functions. The event emitter functions
     * like .emit and .on will be real.
     * @param mockProperties An object with the mock property or function implementations. 'getters'
     * are correctly cloned to this event emitter.
     */
    constructor(mockProperties: Partial<Record<MethodLikeKeys<T> | PropertyLikeKeys<T>, unknown>> = {}) {
        super();
        // We must use defineProperties and not assign as the former clones getters correctly,
        // whereas the latter invokes the getter and sets the return value permanently on the
        // destination object.
        Object.defineProperties(this, Object.getOwnPropertyDescriptors(mockProperties));
    }
}

/**
 * Mock client with real event emitter
 * useful for testing code that listens
 * to MatrixClient events
 */
export class MockClientWithEventEmitter extends EventEmitter {
    constructor(mockProperties: Partial<Record<MethodLikeKeys<MatrixClient>, unknown>> = {}) {
        super();

        Object.assign(this, mockProperties);
    }
}

/**
 * - make a mock client
 * - cast the type to mocked(MatrixClient)
 * - spy on MatrixClientPeg.get to return the mock
 * eg
 * ```
 * const mockClient = getMockClientWithEventEmitter({
        getUserId: vi.fn().mockReturnValue(aliceId),
    });
 * ```
 *
 * See also {@link stubClient} which does something similar but uses a more complete mock client.
 */
export const getMockClientWithEventEmitter = (
    mockProperties: Partial<Record<keyof MatrixClient, unknown>>,
): MockedObject<MatrixClient> => {
    const mock = vi.mocked(new MockClientWithEventEmitter(mockProperties) as unknown as MatrixClient);

    vi.spyOn(MatrixClientPeg, "get").mockReturnValue(mock);
    vi.spyOn(MatrixClientPeg, "safeGet").mockReturnValue(mock);

    // Stores only adopt a client with a sync state on start, so default to one which is already syncing
    if (!("getSyncState" in mockProperties)) {
        mock.getSyncState = vi.fn<MatrixClient["getSyncState"]>().mockReturnValue(SyncState.Syncing);
    }

    // @ts-ignore simplified test stub
    mock.canSupport = new Map();
    Object.keys(Feature).forEach((feature) => {
        mock.canSupport.set(feature as Feature, ServerSupport.Stable);
    });
    return mock;
};

export const unmockClientPeg = () => {
    vi.spyOn(MatrixClientPeg, "get").mockRestore();
    vi.spyOn(MatrixClientPeg, "safeGet").mockRestore();
};

/**
 * Returns basic mocked client methods related to the current user
 * ```
 * const mockClient = getMockClientWithEventEmitter({
        ...mockClientMethodsUser('@mytestuser:domain'),
    });
 * ```
 */
export const mockClientMethodsUser = (userId = "@alice:domain") => ({
    getUserId: vi.fn<MatrixClient["getUserId"]>().mockReturnValue(userId),
    getDomain: vi.fn<MatrixClient["getDomain"]>().mockReturnValue(userId.split(":")[1]),
    getSafeUserId: vi.fn<MatrixClient["getSafeUserId"]>().mockReturnValue(userId),
    getUser: vi.fn<MatrixClient["getUser"]>().mockReturnValue(new User(userId)),
    isGuest: vi.fn<MatrixClient["isGuest"]>().mockReturnValue(false),
    mxcUrlToHttp: vi.fn<MatrixClient["mxcUrlToHttp"]>().mockReturnValue("mock-mxcUrlToHttp"),
    credentials: { userId },
    getThreePids: vi.fn<MatrixClient["getThreePids"]>().mockResolvedValue({ threepids: [] }),
    getAccessToken: vi.fn<MatrixClient["getAccessToken"]>(),
    getDeviceId: vi.fn<MatrixClient["getDeviceId"]>(),
    getAccountData: vi.fn<MatrixClient["getAccountData"]>(),
});

/**
 * Returns basic mocked client methods related to rendering events
 * ```
 * const mockClient = getMockClientWithEventEmitter({
        ...mockClientMethodsUser('@mytestuser:domain'),
    });
 * ```
 */
export const mockClientMethodsEvents = () => ({
    decryptEventIfNeeded: vi.fn<MatrixClient["decryptEventIfNeeded"]>(),
    getPushActionsForEvent: vi.fn<MatrixClient["getPushActionsForEvent"]>(),
});

/**
 * Returns basic mocked pushProcessor
 */
export const mockClientPushProcessor = () => ({
    pushProcessor: {
        getPushRuleById: vi.fn<PushProcessor["getPushRuleById"]>(),
        ruleMatchesEvent: vi.fn<PushProcessor["ruleMatchesEvent"]>(),
    },
});

/**
 * Returns basic mocked client methods related to server support
 */
export const mockClientMethodsServer = (): Partial<
    Record<MethodLikeKeys<MatrixClient> | PropertyLikeKeys<MatrixClient>, unknown>
> => ({
    getIdentityServerUrl: vi.fn(),
    getHomeserverUrl: vi.fn(),
    getCapabilities: vi.fn().mockResolvedValue({}),
    getCachedCapabilities: vi.fn().mockResolvedValue({}),
    getClientWellKnown: vi.fn().mockReturnValue({}),
    waitForClientWellKnown: vi.fn().mockResolvedValue({}),
    cachedRtcTransports: {
        wait: vi.fn().mockResolvedValue([]),
        get: vi.fn().mockReturnValue([]),
    },
    doesServerSupportUnstableFeature: vi.fn().mockResolvedValue(false),
    isVersionSupported: vi.fn().mockResolvedValue(false),
    getVersions: vi.fn().mockResolvedValue({}),
    isFallbackICEServerAllowed: vi.fn(),
});

export const mockClientMethodsDevice = (
    deviceId = "test-device-id",
): Partial<Record<MethodLikeKeys<MatrixClient>, unknown>> => ({
    getDeviceId: vi.fn().mockReturnValue(deviceId),
    getDevices: vi.fn().mockResolvedValue({ devices: [] }),
});

export const mockClientMethodsCrypto = (): Partial<
    Record<MethodLikeKeys<MatrixClient> | PropertyLikeKeys<MatrixClient>, unknown>
> => {
    const crypto = {
        getUserDeviceInfo: vi.fn(),
        getDeviceVerificationStatus: vi.fn().mockResolvedValue(null),
        getCrossSigningStatus: vi.fn().mockResolvedValue({
            publicKeysOnDevice: true,
            privateKeysInSecretStorage: false,
            privateKeysCachedLocally: {
                masterKey: true,
                selfSigningKey: true,
                userSigningKey: true,
            },
        }),
        isCrossSigningReady: vi.fn().mockResolvedValue(true),
        isSecretStorageReady: vi.fn(),
        isDehydrationSupported: vi.fn().mockResolvedValue(undefined),
        getSessionBackupPrivateKey: vi.fn(),
        getVersion: vi.fn().mockReturnValue("Version 0"),
        getOwnDeviceKeys: vi.fn().mockReturnValue(new Promise(() => {})),
        getCrossSigningKeyId: vi.fn(),
        isEncryptionEnabledInRoom: vi.fn().mockResolvedValue(false),
        getKeyBackupInfo: vi.fn().mockResolvedValue(null),
    };

    return {
        isKeyBackupKeyStored: vi.fn(),
        secretStorage: {
            getKey: vi.fn().mockResolvedValue(null),
            hasKey: vi.fn(),
            isStored: vi.fn().mockResolvedValue(null),
            getDefaultKeyId: vi.fn().mockResolvedValue(null),
        },
        getCrypto: vi.fn().mockReturnValue(crypto),
    };
};

export const mockClientMethodsRooms = (rooms: Room[] = []): Partial<Record<MethodLikeKeys<MatrixClient>, unknown>> => ({
    getVisibleRooms: vi.fn().mockReturnValue(rooms),
    getRooms: vi.fn().mockReturnValue(rooms),
    getRoom: vi.fn((roomId) => rooms.find((r) => r.roomId === roomId) ?? null),
    isRoomEncrypted: vi.fn(),
});
