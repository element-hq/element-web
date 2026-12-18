/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeAll, beforeEach, afterEach, type Mocked } from "vitest";
import React, { type ComponentProps, createRef, type RefObject } from "react";
import { cleanup, fireEvent, render, type RenderResult, screen, waitFor, within, act } from "test-utils-rtl";
import {
    ClientEvent,
    type MatrixClient,
    MatrixEvent,
    Room,
    SyncState,
    OAuth2,
    type BearerTokenResponse,
    OAuth2Error,
} from "matrix-js-sdk/src/matrix";
import { type MediaHandler } from "matrix-js-sdk/src/webrtc/mediaHandler";
import * as MatrixJs from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { sleep } from "matrix-js-sdk/src/utils";
import {
    CryptoEvent,
    type DeviceVerificationStatus,
    UserVerificationStatus,
    type CryptoApi,
} from "matrix-js-sdk/src/crypto-api";
import fetchMock from "@fetch-mock/vitest";
import * as qrLogin from "matrix-js-sdk/src/rendezvous";
import {
    clearAllModals,
    createStubMatrixRTC,
    filterConsole,
    flushPromises,
    getMockClientWithEventEmitter,
    mockClientMethodsServer,
    mockClientMethodsUser,
    MockClientWithEventEmitter,
    mockPlatformPeg,
    resetJsDomAfterEach,
    unmockClientPeg,
} from "test-utils";
import { makeDelegatedAuthMetadata } from "test-utils/auth.ts";

import MatrixChat from "../../components/structures/MatrixChat";
import * as StorageAccess from "../../utils/StorageAccess";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { UserTab } from "../../components/views/dialogs/UserTab";
import * as leaveRoomUtils from "../../utils/leave-behaviour";
import { OAuthClientError } from "../../utils/oauth/error";
import { CallStore } from "../../stores/CallStore";
import { type Call } from "../../models/Call";
import { PosthogAnalytics } from "../../PosthogAnalytics";
import PlatformPeg from "../../PlatformPeg";
import EventIndexPeg from "../../indexing/EventIndexPeg";
import MediaDeviceHandler from "../../MediaDeviceHandler";
import * as Lifecycle from "../../Lifecycle";
import { LegacyCryptoStoreError } from "../../utils/LegacyCryptoStoreError.ts";
import { SSO_HOMESERVER_URL_KEY, SSO_ID_SERVER_URL_KEY } from "../../BasePlatform";
import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import DMRoomMap from "../../utils/DMRoomMap";
import { ReleaseAnnouncementStore } from "../../stores/ReleaseAnnouncementStore";
import { DRAFT_LAST_CLEANUP_KEY } from "../../DraftCleaner";
import { UIComponent, UIFeature } from "../../settings/UIFeature";
import AutoDiscoveryUtils from "../../utils/AutoDiscoveryUtils";
import { type ValidatedServerConfig } from "../../utils/ValidatedServerConfig";
import Modal from "../../Modal.tsx";
import { SetupEncryptionStore } from "../../stores/SetupEncryptionStore.ts";
import { ShareFormat } from "../../dispatcher/payloads/SharePayload.ts";
import { clearStorage } from "../../Lifecycle";
import UserSettingsDialog from "../../components/views/dialogs/UserSettingsDialog.tsx";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import { type QrLoginCredentials } from "../../components/views/auth/LoginWithQR.tsx";
import { storeAuthContext } from "../../utils/oauth/persistOAuthSettings.ts";
import { shouldShowComponent } from "../../customisations/helpers/UIComponents";
import CreateRoomDialog from "../views/dialogs/CreateRoomDialog.tsx";

vi.mock("../../customisations/helpers/UIComponents", async (importOriginal) => {
    const original = await importOriginal<typeof import("../../customisations/helpers/UIComponents")>();
    return { shouldShowComponent: vi.fn(original.shouldShowComponent) };
});

// Stub out ThemeWatcher as the necessary bits for themes are done in element-web's index.html and thus are lacking here,
// plus JSDOM's implementation of CSSStyleDeclaration has a bunch of differences to real browsers which cause issues.
vi.mock("../../settings/watchers/ThemeWatcher");
vi.mock("../../theme");

vi.mock("../../async-components/views/dialogs/security/RecoveryMethodRemovedDialog", () => ({
    __test: true,
    __esModule: true,
    default: () => <span>mocked dialog</span>,
}));

/** The matrix versions our mock server claims to support */
const SERVER_SUPPORTED_MATRIX_VERSIONS = ["v1.1", "v1.5", "v1.6", "v1.8", "v1.9"];

function createMockCrypto(): CryptoApi {
    return {
        getVersion: vi.fn().mockReturnValue("Version 0"),
        getVerificationRequestsToDeviceInProgress: vi.fn().mockReturnValue([]),
        getUserDeviceInfo: vi.fn().mockReturnValue({
            get: vi
                .fn()
                .mockReturnValue(
                    new Map([
                        [
                            "devid",
                            { deviceId: "devid", dehydrated: false, getIdentityKey: vi.fn().mockReturnValue("k") },
                        ],
                    ]),
                ),
        }),
        getUserVerificationStatus: vi.fn().mockResolvedValue(new UserVerificationStatus(true, true, false)),
        setDeviceIsolationMode: vi.fn(),
        isDehydrationSupported: vi.fn().mockReturnValue(false),
        getDeviceVerificationStatus: vi.fn().mockResolvedValue({ signedByOwner: true } as DeviceVerificationStatus),
        isCrossSigningReady: vi.fn().mockReturnValue(false),
        requestOwnUserVerification: vi.fn().mockResolvedValue({ cancel: vi.fn(), on: vi.fn() }),
    } as any;
}

describe("<MatrixChat />", () => {
    const userId = "@alice:server.org";
    const deviceId = "qwertyui";
    const accessToken = "abc123";
    const refreshToken = "def456";
    let bootstrapDeferred: PromiseWithResolvers<void>;
    let oauthLoginDeferred: PromiseWithResolvers<BearerTokenResponse>;
    let qrSignInDeferred: PromiseWithResolvers<Awaited<ReturnType<typeof qrLogin.signInByGeneratingQR>>> | undefined;
    // reused in createClient mock below
    const getMockClientMethods = () => ({
        ...mockClientMethodsUser(userId),
        ...mockClientMethodsServer(),
        getVersions: vi.fn().mockResolvedValue({ versions: SERVER_SUPPORTED_MATRIX_VERSIONS }),
        startClient: async function () {
            // This `sleep` is a horrible hack, for which I am sorry.
            //
            // MatrixChat uses its `view` state as the tracker for the current state of its state machine. However,
            // React state does not update immediately, with the result that if the client starts too quickly after the
            // "OnLoggedIn" action, the state machine will be confused and the view will not be correctly updated.
            //
            // In practice it takes a little time for the client to start up (it has to read a load of stuff from
            // indexedDB, so in some ways this is just a more realistic simulation of the real world 😇
            await sleep(1);

            this.getSyncState.mockReturnValue(SyncState.Prepared);
            // @ts-ignore
            this.emit(ClientEvent.Sync, SyncState.Prepared, null);
        },
        stopClient: vi.fn(),
        setCanResetTimelineCallback: vi.fn(),
        isInitialSyncComplete: vi.fn(),
        getSyncState: vi.fn(),
        getSsoLoginUrl: vi.fn(),
        getSyncStateData: vi.fn().mockReturnValue(null),
        getThirdpartyProtocols: vi.fn().mockResolvedValue({}),
        getClientWellKnown: vi.fn().mockReturnValue({}),
        getRTCTransports: vi.fn().mockResolvedValue([]),
        cachedRtcTransports: {
            wait: vi.fn().mockResolvedValue([]),
            get: vi.fn().mockReturnValue([]),
        },
        waitForClientWellKnown: vi.fn().mockResolvedValue({}),
        isVersionSupported: vi.fn().mockResolvedValue(false),
        initRustCrypto: vi.fn(),
        getRoom: vi.fn(),
        getMediaHandler: vi.fn().mockReturnValue({
            setVideoInput: vi.fn(),
            setAudioInput: vi.fn(),
            setAudioSettings: vi.fn(),
            stopAllStreams: vi.fn(),
        } as unknown as MediaHandler),
        setAccountData: vi.fn(),
        store: {
            destroy: vi.fn(),
            startup: vi.fn(),
        },
        login: vi.fn(),
        loginFlows: vi.fn().mockResolvedValue({ flows: [] }),
        isGuest: vi.fn().mockReturnValue(false),
        clearStores: vi.fn(),
        setGuest: vi.fn(),
        setNotifTimelineSet: vi.fn(),
        getAccountData: vi.fn(),
        doesServerSupportUnstableFeature: vi.fn().mockResolvedValue(false),
        getDevices: vi.fn().mockResolvedValue({ devices: [] }),
        getProfileInfo: vi.fn().mockResolvedValue({
            displayname: "Ernie",
        }),
        getVisibleRooms: vi.fn().mockReturnValue([]),
        getRooms: vi.fn().mockReturnValue([]),
        getCrypto: vi.fn().mockReturnValue({
            getVerificationRequestsToDeviceInProgress: vi.fn().mockReturnValue([]),
            isCrossSigningReady: vi.fn().mockReturnValue(false),
            isDehydrationSupported: vi.fn().mockReturnValue(false),
            getUserDeviceInfo: vi.fn().mockReturnValue(new Map()),
            getUserVerificationStatus: vi.fn().mockResolvedValue(new UserVerificationStatus(false, false, false)),
            getVersion: vi.fn().mockReturnValue("1"),
            setDeviceIsolationMode: vi.fn(),
            userHasCrossSigningKeys: vi.fn(),
            getActiveSessionBackupVersion: vi.fn().mockResolvedValue(null),
            globalBlacklistUnverifiedDevices: false,
            // This needs to not finish immediately because we need to test the screen appears
            bootstrapCrossSigning: vi.fn().mockImplementation(() => bootstrapDeferred.promise),
            getKeyBackupInfo: vi.fn().mockResolvedValue(null),
        }),
        secretStorage: {
            getKey: vi.fn().mockResolvedValue(null),
            isStored: vi.fn().mockReturnValue(null),
        },
        matrixRTC: createStubMatrixRTC(),
        getDehydratedDevice: vi.fn(),
        whoami: vi.fn(),
        logout: vi.fn(),
        getDeviceId: vi.fn(),
        forget: () => Promise.resolve(),
        getAuthMetadata: vi.fn().mockRejectedValue(new Error("Legacy auth")),
        deleteExtendedProfileProperty: vi.fn(),
    });
    let mockClient: Mocked<MatrixClient>;
    const serverConfig = {
        hsUrl: "https://test.com",
        hsName: "Test Server",
        hsNameIsDifferent: false,
        isUrl: "https://is.com",
        isDefault: true,
        isNameResolvable: true,
        warning: "",
    };
    let defaultProps: ComponentProps<typeof MatrixChat>;
    const getComponent = (
        props: Partial<ComponentProps<typeof MatrixChat>> = {},
        ref?: RefObject<MatrixChat | null>,
    ) => {
        return render(<MatrixChat {...defaultProps} {...props} ref={ref} />);
    };

    // make test results readable
    filterConsole(
        "Failed to parse localStorage object",
        "Sync store cannot be used on this browser",
        "Crypto store cannot be used on this browser",
        "Storage consistency checks failed",
        "LegacyCallHandler: missing <audio",
    );

    /** populate storage with details of a persisted session */
    async function populateStorageForSession() {
        localStorage.setItem("mx_hs_url", serverConfig.hsUrl);
        localStorage.setItem("mx_is_url", serverConfig.isUrl);
        // TODO: nowadays the access token lives (encrypted) in indexedDB, and localstorage is only used as a fallback.
        localStorage.setItem("mx_access_token", accessToken);
        localStorage.setItem("mx_user_id", userId);
        localStorage.setItem("mx_device_id", deviceId);
    }

    beforeEach(async () => {
        vi.spyOn(MediaDeviceHandler, "loadDevices").mockResolvedValue(undefined);
        vi.doMock("../../utils/SessionLock.ts", () => ({
            getSessionLock: vi.fn().mockResolvedValue(true),
            checkSessionLockFree: vi.fn().mockReturnValue(true),
        }));

        await clearStorage();
        Lifecycle.setSessionLockNotStolen();

        defaultProps = {
            config: {
                brand: "Test",
                help_url: "help_url",
                help_encryption_url: "help_encryption_url",
                feedback: {
                    existing_issues_url: "https://feedback.org/existing",
                    new_issue_url: "https://feedback.org/new",
                },
                validated_server_config: serverConfig,
            },
            onNewScreen: vi.fn(),
            onTokenLoginCompleted: vi.fn(),
            urlParams: {},
        };

        mockClient = getMockClientWithEventEmitter(getMockClientMethods());
        vi.spyOn(MatrixJs, "createClient").mockReturnValue(mockClient);

        vi.spyOn(defaultDispatcher, "dispatch").mockClear();
        vi.spyOn(defaultDispatcher, "fire").mockClear();

        DMRoomMap.makeShared(mockClient);

        vi.spyOn(AutoDiscoveryUtils, "validateServerConfigWithStaticUrls").mockResolvedValue(
            {} as ValidatedServerConfig,
        );

        bootstrapDeferred = Promise.withResolvers();

        await clearAllModals();

        oauthLoginDeferred = Promise.withResolvers<BearerTokenResponse>();
        // Guard against an unhandled rejection if we settle this in `afterEach` without a consumer having awaited it.
        oauthLoginDeferred.promise.catch(() => {});
        vi.spyOn(OAuth2.prototype, "completeAuthorizationCodeGrant").mockImplementation(
            () => oauthLoginDeferred.promise,
        );
    });

    afterEach(async () => {
        try {
            cleanup();
        } catch {
            // Allow it to fail without throwing this hook
        }

        bootstrapDeferred.resolve();
        oauthLoginDeferred.reject(new Error("Test teardown"));
        qrSignInDeferred?.reject(new Error("Test teardown"));
        qrSignInDeferred = undefined;

        // @ts-ignore
        DMRoomMap.setShared(null);

        // emit a loggedOut event so that all of the Store singletons forget about their references to the mock client
        // (must be sync otherwise the next test will start before it happens)
        act(() => defaultDispatcher.dispatch({ action: Action.OnLoggedOut }, true));

        localStorage.clear();
        vi.clearAllTimers();

        // RTL cleanup won't touch roots we render ourselves so clean those up manually
        await clearAllModals();

        // This is a massive hack, but a lot of these tests end up completing while the login flow is still proceeding.
        // So then, we start the next test while stuff is still ongoing from the previous test, which messes up the current test.
        // There is no obvious event we could wait for which indicates that everything has completed,
        // since each test does something different. Instead, we just let real timers and microtasks drain.
        await act(() => sleep(200));

        // Anything the drain kicked off may have opened a dialog again
        await clearAllModals();

        vi.restoreAllMocks();
    });

    resetJsDomAfterEach();

    it("should render spinner while app is loading", () => {
        const { container } = getComponent();

        expect(container).toMatchSnapshot();
    });

    it("should show the 'This device cannot be used' screen if the device was never migrated off legacy crypto", async () => {
        // Starting the client is what runs crypto init; make it fail the way MatrixClientPeg does
        // for a device which still holds an un-migrated legacy crypto store.
        vi.spyOn(Lifecycle, "loadSession").mockRejectedValue(new LegacyCryptoStoreError());
        vi.spyOn(logger, "error").mockImplementation(() => {});

        getComponent();

        await waitFor(() => {
            expect(screen.getByRole("heading", { name: "This device cannot be used" })).toBeInTheDocument();
        });
    });

    it("should fire to focus the message composer", async () => {
        getComponent();
        defaultDispatcher.dispatch({ action: Action.ViewRoom, room_id: "!room:server.org", focusNext: "composer" });
        await waitFor(() => {
            expect(defaultDispatcher.fire).toHaveBeenCalledWith(Action.FocusSendMessageComposer);
        });
    });

    it("should fire to focus the threads panel", async () => {
        getComponent();
        defaultDispatcher.dispatch({ action: Action.ViewRoom, room_id: "!room:server.org", focusNext: "threadsPanel" });
        await waitFor(() => {
            expect(defaultDispatcher.fire).toHaveBeenCalledWith(Action.FocusThreadsPanel);
        });
    });

    it("should notify resizenotifier when left panel hidden", async () => {
        getComponent();

        vi.spyOn(SDKContextClass.instance.resizeNotifier, "notifyLeftHandleResized");

        defaultDispatcher.dispatch({ action: "hide_left_panel" });

        await waitFor(() =>
            expect(vi.mocked(SDKContextClass.instance.resizeNotifier.notifyLeftHandleResized)).toHaveBeenCalled(),
        );
    });

    it("should notify resizenotifier when left panel shown", async () => {
        getComponent();

        vi.spyOn(SDKContextClass.instance.resizeNotifier, "notifyLeftHandleResized");

        defaultDispatcher.dispatch({ action: "show_left_panel" });

        await waitFor(() =>
            expect(vi.mocked(SDKContextClass.instance.resizeNotifier.notifyLeftHandleResized)).toHaveBeenCalled(),
        );
    });

    describe("qr login", () => {
        beforeAll(async () => {
            // Preload to avoid the first lazy-load hitting a test timeout
            await import("../../async-components/views/dialogs/QrLoginDialog");
        });

        beforeEach(() => {
            const authConfig = makeDelegatedAuthMetadata();
            defaultProps.config.validated_server_config!.delegatedAuthentication = authConfig;
            fetchMock.post(authConfig.registration_endpoint!, { client_id: "abc123" });
            mockPlatformPeg({
                getOAuthClientMetadata: vi.fn().mockReturnValue({
                    client_name: "App name",
                    client_uri: "https://company",
                    redirect_uris: ["https://app"],
                    logo_uri: "https://company/logo.png",
                    application_type: "web",
                }),
            });
            qrSignInDeferred = Promise.withResolvers();
            // Guard against an unhandled rejection if we settle this in `afterEach` without a consumer having awaited it.
            qrSignInDeferred.promise.catch(() => {});
            vi.spyOn(qrLogin, "signInByGeneratingQR").mockReturnValue(qrSignInDeferred.promise);
        });

        it("should open QrLoginDialog on ViewQrLogin action", async () => {
            getComponent();
            defaultDispatcher.fire(Action.ViewQrLogin);
            await expect(screen.findByRole("dialog", { name: "Sign in with QR code" })).resolves.toMatchSnapshot();
        });

        it("should ignore ViewQrLogin action when logged in", async () => {
            await populateStorageForSession();
            getComponent();
            // wait for logged in view to load
            await screen.findByLabelText("User menu");

            defaultDispatcher.fire(Action.ViewQrLogin);
            expect(screen.queryByRole("dialog", { name: "Sign in with QR code" })).not.toBeInTheDocument();
        });

        it("should fire ViewQrLogin action on 'qr_login' route", async () => {
            const ref = createRef<MatrixChat>();
            getComponent({}, ref);
            ref.current!.showScreen("qr_login");
            await expect(screen.findByRole("dialog", { name: "Sign in with QR code" })).resolves.toMatchSnapshot();
        });

        it("should handle qr login completed", async () => {
            const qrCreds: QrLoginCredentials = {
                accessToken: "at",
                homeserverUrl: "https://homeserver",
                clientId: "ci",
                deviceId: "di",
                secrets: {
                    cross_signing: {
                        master_key: "mk",
                        self_signing_key: "ssk",
                        user_signing_key: "usk",
                    },
                },
            };

            mockClient.whoami.mockResolvedValue({ user_id: "@user:homeserver", device_id: qrCreds.deviceId });
            mockClient.getCrypto.mockReturnValue({
                ...createMockCrypto(),
                crossSignDevice: vi.fn().mockResolvedValue(undefined),
                importSecretsBundle: vi.fn().mockResolvedValue(undefined),
            });
            getComponent();

            const createDialogSpy = vi.spyOn(Modal, "createDialog").mockReturnValue({} as any);

            // Assert welcome screen
            await screen.findByText("Welcome to Test");

            // Open QR dialog so we can grab the onLoggedIn method
            defaultDispatcher.fire(Action.ViewQrLogin, true);
            expect(createDialogSpy).toHaveBeenCalledWith(
                expect.anything(),
                {
                    onLoggedIn: expect.any(Function),
                    serverConfig: defaultProps.config.validated_server_config,
                },
                "mx_LoginWithQR_dialog",
                false,
                true,
            );
            const { onLoggedIn } = createDialogSpy.mock.calls[0][1] as {
                onLoggedIn(creds: QrLoginCredentials): Promise<void>;
            };

            const configureFromCompletedSpy = vi.spyOn(Lifecycle, "configureFromCompletedOAuthLogin");
            const restoreSessionSpy = vi.spyOn(Lifecycle, "restoreSessionFromStorage");
            const prom = onLoggedIn(qrCreds);

            await waitFor(() =>
                expect(configureFromCompletedSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        accessToken: qrCreds.accessToken,
                        homeserverUrl: qrCreds.homeserverUrl,
                    }),
                ),
            );
            await waitFor(() => expect(restoreSessionSpy).toHaveBeenCalled());
            await waitFor(() =>
                expect(mockClient.getCrypto()!.importSecretsBundle).toHaveBeenCalledWith(qrCreds.secrets),
            );

            await prom;

            // initial sync
            mockClient.emit(ClientEvent.Sync, SyncState.Prepared, null);
            // wait for logged in view to load
            await screen.findByLabelText("User menu");
        });
    });

    describe("when query params have a OIDC params", () => {
        const homeserverUrl = "https://matrix.org";
        const identityServerUrl = "https://is.org";
        const clientId = "xyz789";

        const code = "test-oidc-auth-code";
        const state = "test-oidc-state";
        const urlParams = {
            oauth2: {
                code,
                state: state,
            },
        };

        const deviceId = "test-device-id";
        const accessToken = "test-access-token-from-oidc";

        const tokenResponse: BearerTokenResponse = {
            access_token: accessToken,
            refresh_token: undefined,
            scope: "test",
            token_type: "Bearer",
            expires_in: 12345,
        };

        let loginClient!: ReturnType<typeof getMockClientWithEventEmitter>;

        const expectOAuthError = async (
            errorMessage = "Something went wrong during authentication. Go to the sign in page and try again.",
        ): Promise<void> => {
            await flushPromises();
            const dialog = await screen.findByRole("dialog");

            await waitFor(() => expect(within(dialog).getByText(errorMessage)).toBeInTheDocument());
        };

        beforeEach(() => {
            vi.mocked(OAuth2.prototype.completeAuthorizationCodeGrant).mockResolvedValue(tokenResponse);

            loginClient = getMockClientWithEventEmitter(getMockClientMethods());
            // this is used to create a temporary client during login
            vi.spyOn(MatrixJs, "createClient").mockReturnValue(loginClient);

            vi.spyOn(logger, "error").mockClear();
            vi.spyOn(logger, "log").mockClear();

            mockPlatformPeg();

            loginClient.whoami.mockResolvedValue({
                user_id: userId,
                device_id: deviceId,
                is_guest: false,
            });
            storeAuthContext({
                homeserverUrl,
                identityServerUrl,
                metadata: makeDelegatedAuthMetadata(),
                state,
                authContext: {
                    clientId,
                    codeVerifier: "123456",
                    deviceId,
                },
            });
        });

        it("should fail when fragment params do not include valid code and state", async () => {
            const urlParams = {
                oauth2: {
                    code: "",
                    state: "abc",
                },
            };
            getComponent({ urlParams });

            await flushPromises();

            expect(logger.error).toHaveBeenCalledWith(
                "Failed to login via OAuth",
                new Error(OAuthClientError.InvalidFragmentParameters),
            );

            await expectOAuthError();
        });

        it("should make correct request to complete authorization", async () => {
            getComponent({ urlParams });

            await waitFor(() => {
                expect(OAuth2.prototype.completeAuthorizationCodeGrant).toHaveBeenCalledWith(code, expect.anything());
            });
        });

        it("should look up userId using access token", async () => {
            getComponent({ urlParams });

            await waitFor(() => {
                // check we used a client with the correct accesstoken
                expect(MatrixJs.createClient).toHaveBeenCalledWith({
                    baseUrl: homeserverUrl,
                    accessToken,
                    idBaseUrl: identityServerUrl,
                });
            });
            expect(loginClient.whoami).toHaveBeenCalled();
        });

        it("should log error and return to welcome page when userId lookup fails", async () => {
            loginClient.whoami.mockRejectedValue(new Error("oups"));
            getComponent({ urlParams });

            await waitFor(() => {
                expect(logger.error).toHaveBeenCalledWith(
                    "Failed to login via OAuth",
                    new Error("Failed to retrieve userId using accessToken"),
                );
            });
            await expectOAuthError();
        });

        it("should call onTokenLoginCompleted", async () => {
            const onTokenLoginCompleted = vi.fn();
            getComponent({ urlParams, onTokenLoginCompleted });

            await waitFor(() => expect(onTokenLoginCompleted).toHaveBeenCalled());
        });

        describe("when login fails", () => {
            beforeEach(() => {
                vi.mocked(OAuth2.prototype.completeAuthorizationCodeGrant).mockRejectedValue(
                    new Error(OAuth2Error.CodeExchangeFailed),
                );
            });

            it("should log and return to welcome page with correct error when login state is not found", async () => {
                sessionStorage.clear();
                vi.mocked(OAuth2.prototype.completeAuthorizationCodeGrant).mockRejectedValue(
                    new Error(OAuth2Error.MissingOrInvalidStoredState),
                );
                getComponent({ urlParams });

                await flushPromises();

                expect(logger.error).toHaveBeenCalledWith(
                    "Failed to login via OAuth",
                    new Error(OAuth2Error.MissingOrInvalidStoredState),
                );

                await expectOAuthError(
                    "We asked the browser to remember which account provider you use to let you sign in, but unfortunately your browser has forgotten it. Go to the sign in page and try again.",
                );
            });

            it("should log and return to welcome page", async () => {
                getComponent({ urlParams });

                await flushPromises();

                expect(logger.error).toHaveBeenCalledWith(
                    "Failed to login via OAuth",
                    new Error(OAuth2Error.CodeExchangeFailed),
                );

                // warning dialog
                await expectOAuthError();
            });

            it("should not clear storage", async () => {
                getComponent({ urlParams });

                await flushPromises();

                expect(loginClient.clearStores).not.toHaveBeenCalled();
            });

            it("should not store clientId or issuer", async () => {
                const sessionStorageSetSpy = vi.spyOn(sessionStorage, "setItem");
                getComponent({ urlParams });

                await flushPromises();

                expect(sessionStorageSetSpy).not.toHaveBeenCalledWith("mx_oidc_client_id", clientId);
            });
        });

        describe("when login succeeds", () => {
            afterEach(() => {
                SettingsStore.reset();
            });

            it("should persist login credentials", async () => {
                getComponent({ urlParams });

                await waitFor(() => expect(localStorage.getItem("mx_device_id")).toEqual(deviceId));
                expect(localStorage.getItem("mx_hs_url")).toEqual(homeserverUrl);
                expect(localStorage.getItem("mx_user_id")).toEqual(userId);
                expect(localStorage.getItem("mx_has_access_token")).toEqual("true");
            });

            it("should store clientId and issuer in session storage", async () => {
                getComponent({ urlParams });

                await waitFor(() => expect(localStorage.getItem("mx_oidc_client_id")).toEqual(clientId));
            });

            it("should set logged in and start MatrixClient", async () => {
                getComponent({ urlParams });

                defaultDispatcher.dispatch({
                    action: Action.WillStartClient,
                });
                // client successfully started
                // Waiting for login -> startMatrixClient, which can be slow.
                // Allow more time than the 1s default.
                await waitFor(
                    () => expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({ action: Action.ClientStarted }),
                    { timeout: 5000 },
                );

                // set up keys screen is rendered
                await expect(screen.findByText("Setting up keys")).resolves.toBeInTheDocument();
            }, 15000);

            it("should persist device language when available", async () => {
                await SettingsStore.setValue("language", null, SettingLevel.DEVICE, "en");
                const languageBefore = SettingsStore.getValueAt(SettingLevel.DEVICE, "language", null, true, true);

                vi.spyOn(Lifecycle, "attemptDelegatedAuthLogin");

                getComponent({ urlParams });
                await flushPromises();

                expect(Lifecycle.attemptDelegatedAuthLogin).toHaveBeenCalled();
                const languageAfter = SettingsStore.getValueAt(SettingLevel.DEVICE, "language", null, true, true);
                expect(languageBefore).toEqual(languageAfter);
            });

            it("should not persist device language when not available", async () => {
                await SettingsStore.setValue("language", null, SettingLevel.DEVICE, null);
                const languageBefore = SettingsStore.getValueAt(SettingLevel.DEVICE, "language", null, true, true);

                vi.spyOn(Lifecycle, "attemptDelegatedAuthLogin");

                getComponent({ urlParams });
                await flushPromises();

                expect(Lifecycle.attemptDelegatedAuthLogin).toHaveBeenCalled();
                const languageAfter = SettingsStore.getValueAt(SettingLevel.DEVICE, "language", null, true, true);
                expect(languageBefore).toEqual(languageAfter);
            });
        });
    });

    describe("with an existing session", () => {
        const mockidb: Record<string, Record<string, string>> = {
            account: {
                mx_access_token: accessToken,
                mx_refresh_token: refreshToken,
            },
        };

        beforeEach(async () => {
            await populateStorageForSession();
            vi.spyOn(StorageAccess, "idbLoad").mockImplementation(async (table, key) => {
                const safeKey = Array.isArray(key) ? key[0] : key;
                return mockidb[table]?.[safeKey];
            });
        });

        const getComponentAndWaitForReady = async (
            props: Partial<ComponentProps<typeof MatrixChat>> = {},
        ): Promise<RenderResult> => {
            const renderResult = getComponent(props);

            // we think we are logged in, but are still waiting for the /sync to complete
            await screen.findByText("Logout");
            // initial sync
            mockClient.emit(ClientEvent.Sync, SyncState.Prepared, null);
            // wait for logged in view to load
            await screen.findByLabelText("User menu");
            // let things settle
            await flushPromises();
            // and some more for good measure
            // this proved to be a little flaky
            await flushPromises();

            return renderResult;
        };

        it("should render welcome page after login", async () => {
            getComponent();

            // wait for logged in view to load
            await expect(screen.findByLabelText("User menu")).resolves.toBeVisible();

            await expect(screen.findByRole("heading", { level: 1, name: "Welcome Ernie" })).resolves.toBeVisible();
            expect(screen.getByText("Send a Direct Message")).toBeVisible();
        });

        describe("when the client starts before React applies the splash screen", () => {
            const connectionError = new MatrixJs.ConnectionError("fetch failed");

            /**
             * Render MatrixChat, and hold back React's state updates until MatrixChat has handled
             * {@link Action.ClientStarted}: React applies the updates made in an `act` scope only when it ends.
             */
            async function renderAndStartClientBeforeReactUpdates(): Promise<void> {
                const clientStarted = Promise.withResolvers<void>();
                const dispatcherRef = defaultDispatcher.register((payload) => {
                    if (payload.action === Action.ClientStarted) clientStarted.resolve();
                });
                try {
                    getComponent();
                    await act(async () => {
                        await clientStarted.promise;
                        await sleep(0);
                    });
                } finally {
                    defaultDispatcher.unregister(dispatcherRef);
                }
            }

            it("should show the home page once the server can be reached", async () => {
                mockClient.startClient = vi.fn(async () => {
                    mockClient.getSyncState.mockReturnValue(SyncState.Error);
                    mockClient.emit(ClientEvent.Sync, SyncState.Error, null, { error: connectionError });
                });

                await renderAndStartClientBeforeReactUpdates();
                // The client keeps retrying while the server can't be reached
                await act(() => {
                    mockClient.emit(ClientEvent.Sync, SyncState.Error, SyncState.Error, { error: connectionError });
                });
                await expect(screen.findByText("Unable to connect. Retrying…")).resolves.toBeVisible();

                mockClient.getSyncState.mockReturnValue(SyncState.Prepared);
                await act(() => {
                    mockClient.emit(ClientEvent.Sync, SyncState.Prepared, SyncState.Error);
                });

                await expect(screen.findByRole("heading", { level: 1, name: "Welcome Ernie" })).resolves.toBeVisible();
                expect(screen.queryByText("Unable to connect. Retrying…")).not.toBeInTheDocument();
            });

            it("should show the home page from the cached sync while the server can't be reached", async () => {
                mockClient.startClient = vi.fn(async () => {
                    mockClient.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true });
                    mockClient.getSyncState.mockReturnValue(SyncState.Error);
                    mockClient.emit(ClientEvent.Sync, SyncState.Error, SyncState.Prepared, { error: connectionError });
                });

                await renderAndStartClientBeforeReactUpdates();

                await expect(screen.findByRole("heading", { level: 1, name: "Welcome Ernie" })).resolves.toBeVisible();
            });
        });

        it("should not allow starting a chat when DM creation is hidden", async () => {
            vi.mocked(shouldShowComponent).mockImplementation((component) => component !== UIComponent.CreateDM);
            getComponent();

            await expect(screen.findByRole("heading", { level: 1, name: "Welcome Ernie" })).resolves.toBeVisible();
            expect(screen.queryByText("Send a Direct Message")).not.toBeInTheDocument();

            // The action is ignored too, it can be fired from the #/dm URL
            const createDialogSpy = vi.spyOn(Modal, "createDialog");
            defaultDispatcher.dispatch({ action: Action.CreateChat }, true);
            expect(createDialogSpy).not.toHaveBeenCalled();

            vi.mocked(shouldShowComponent).mockReset();
        });

        describe("clean up drafts", () => {
            const roomId = "!room:server.org";
            const unknownRoomId = "!room2:server.org";
            const room = new Room(roomId, mockClient, userId);
            const timestamp = 2345678901234;
            beforeEach(() => {
                localStorage.setItem(`mx_cider_state_${unknownRoomId}`, "fake_content");
                localStorage.setItem(`mx_cider_state_${roomId}`, "fake_content");
                mockClient.getRoom.mockImplementation((id) => [room].find((room) => room.roomId === id) || null);
            });
            it("should clean up drafts", async () => {
                Date.now = vi.fn(() => timestamp);
                localStorage.setItem(`mx_cider_state_${roomId}`, "fake_content");
                localStorage.setItem(`mx_cider_state_${unknownRoomId}`, "fake_content");
                await getComponentAndWaitForReady();
                mockClient.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing);
                // let things settle
                await flushPromises();
                expect(localStorage.getItem(`mx_cider_state_${roomId}`)).not.toBeNull();
                expect(localStorage.getItem(`mx_cider_state_${unknownRoomId}`)).toBeNull();
            });

            it("should clean up wysiwyg drafts", async () => {
                Date.now = vi.fn(() => timestamp);
                localStorage.setItem(`mx_wysiwyg_state_${roomId}`, "fake_content");
                localStorage.setItem(`mx_wysiwyg_state_${unknownRoomId}`, "fake_content");
                await getComponentAndWaitForReady();
                mockClient.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing);
                // let things settle
                await flushPromises();
                expect(localStorage.getItem(`mx_wysiwyg_state_${roomId}`)).not.toBeNull();
                expect(localStorage.getItem(`mx_wysiwyg_state_${unknownRoomId}`)).toBeNull();
            });

            it("should not clean up drafts before expiry", async () => {
                // Set the last cleanup to the recent past
                localStorage.setItem(`mx_cider_state_${unknownRoomId}`, "fake_content");
                localStorage.setItem(DRAFT_LAST_CLEANUP_KEY, String(timestamp - 100));
                await getComponentAndWaitForReady();
                mockClient.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing);
                expect(localStorage.getItem(`mx_cider_state_${unknownRoomId}`)).not.toBeNull();
            });
        });

        describe("onAction()", () => {
            afterEach(() => {
                vi.restoreAllMocks();
            });

            it("ViewUserDeviceSettings should open user device settings", async () => {
                await getComponentAndWaitForReady();

                const createDialog = vi.spyOn(Modal, "createDialog").mockReturnValue({} as any);

                await act(async () => {
                    defaultDispatcher.dispatch({
                        action: Action.ViewUserDeviceSettings,
                    });

                    await waitFor(() =>
                        expect(createDialog).toHaveBeenCalledWith(
                            UserSettingsDialog,
                            { initialTabId: UserTab.SessionManager, sdkContext: expect.any(SDKContextClass) },
                            /*className=*/ undefined,
                            /*isPriority=*/ false,
                            /*isStatic=*/ true,
                        ),
                    );
                });
            });

            describe("room actions", () => {
                const roomId = "!room:server.org";
                const spaceId = "!spaceRoom:server.org";
                const room = new Room(roomId, mockClient, userId);
                const spaceRoom = new Room(spaceId, mockClient, userId);

                beforeEach(() => {
                    mockClient.getRoom.mockImplementation(
                        (id) => [room, spaceRoom].find((room) => room.roomId === id) || null,
                    );
                    vi.spyOn(spaceRoom, "isSpaceRoom").mockReturnValue(true);

                    vi.spyOn(ReleaseAnnouncementStore.instance, "getReleaseAnnouncement").mockReturnValue(null);
                    (room as any).client = mockClient;
                    (spaceRoom as any).client = mockClient;
                });

                describe("forget_room", () => {
                    it("should dispatch after_forget_room action on successful forget", async () => {
                        await clearAllModals();
                        await getComponentAndWaitForReady();

                        // Register a mock function to the dispatcher
                        const fn = vi.fn();
                        defaultDispatcher.register(fn);

                        // Forge the room
                        defaultDispatcher.dispatch({
                            action: "forget_room",
                            room_id: roomId,
                        });

                        // On success, we expect the following action to have been dispatched.
                        await waitFor(() => {
                            expect(fn).toHaveBeenCalledWith({
                                action: Action.AfterForgetRoom,
                                room: room,
                            });
                        });
                    });
                });

                describe("create_room", () => {
                    beforeEach(async () => {
                        await clearAllModals();
                        await getComponentAndWaitForReady();
                    });

                    const mockCreateRoomDialog = () =>
                        vi
                            .spyOn(Modal, "createDialog")
                            .mockReturnValue({ finished: Promise.resolve([false, undefined]) } as any);

                    it("should pass the parent space to the create room dialog", async () => {
                        const createDialog = mockCreateRoomDialog();

                        defaultDispatcher.dispatch({
                            action: Action.CreateRoom,
                            public: true,
                            defaultName: "Test room",
                            parent_space: spaceRoom,
                        });

                        await waitFor(() =>
                            expect(createDialog).toHaveBeenCalledWith(CreateRoomDialog, {
                                type: undefined,
                                defaultPublic: true,
                                defaultName: "Test room",
                                parentSpace: spaceRoom,
                            }),
                        );
                    });

                    it("should open the create room dialog without a parent space", async () => {
                        const createDialog = mockCreateRoomDialog();

                        defaultDispatcher.dispatch({ action: Action.CreateRoom });

                        await waitFor(() =>
                            expect(createDialog).toHaveBeenCalledWith(CreateRoomDialog, {
                                type: undefined,
                                defaultPublic: false,
                                defaultName: undefined,
                                parentSpace: undefined,
                            }),
                        );
                    });
                });

                describe("leave_room", () => {
                    beforeEach(async () => {
                        await clearAllModals();
                        await getComponentAndWaitForReady();
                        // this is thoroughly unit tested elsewhere
                        vi.spyOn(leaveRoomUtils, "leaveRoomBehaviour").mockClear().mockResolvedValue(undefined);
                    });
                    const dispatchAction = () =>
                        defaultDispatcher.dispatch({
                            action: "leave_room",
                            room_id: roomId,
                        });
                    const publicJoinRule = new MatrixEvent({
                        type: "m.room.join_rules",
                        content: {
                            join_rule: "public",
                        },
                    });
                    const inviteJoinRule = new MatrixEvent({
                        type: "m.room.join_rules",
                        content: {
                            join_rule: "invite",
                        },
                    });
                    const restrictedJoinRule = new MatrixEvent({
                        type: "m.room.join_rules",
                        content: {
                            join_rule: "restricted",
                            allow: [{ type: "m.room_membership", room_id: "!authorised-space:server.org" }],
                        },
                    });
                    // A restricted room can name no space at all, and then nobody satisfies the rule.
                    const unauthorisedRestrictedJoinRule = new MatrixEvent({
                        type: "m.room.join_rules",
                        content: {
                            join_rule: "restricted",
                            allow: [],
                        },
                    });
                    describe("for a room", () => {
                        beforeEach(() => {
                            vi.spyOn(room.currentState, "getJoinedMemberCount").mockReturnValue(2);
                            vi.spyOn(room.currentState, "getStateEvents").mockReturnValue(publicJoinRule);
                        });
                        it("should launch a confirmation modal", async () => {
                            dispatchAction();
                            const dialog = await screen.findByRole("dialog");
                            expect(dialog).toMatchSnapshot();
                        });
                        it("should warn when room has only one joined member", async () => {
                            vi.spyOn(room.currentState, "getJoinedMemberCount").mockReturnValue(1);
                            dispatchAction();
                            await screen.findByRole("dialog");
                            expect(
                                screen.getByText(
                                    "You are the only person here. If you leave, no one will be able to join in the future, including you.",
                                ),
                            ).toBeInTheDocument();
                        });
                        it("should warn when room is not public", async () => {
                            vi.spyOn(room.currentState, "getStateEvents").mockReturnValue(inviteJoinRule);
                            dispatchAction();
                            await screen.findByRole("dialog");
                            expect(
                                screen.getByText("This room is private and cannot be rejoined without an invite."),
                            ).toBeInTheDocument();
                        });
                        it("should say a restricted room can be rejoined from an authorised space", async () => {
                            vi.spyOn(room.currentState, "getStateEvents").mockReturnValue(restrictedJoinRule);
                            dispatchAction();
                            await screen.findByRole("dialog");
                            expect(
                                screen.getByText(
                                    "This room is restricted and cannot be rejoined unless you are in one of its authorised spaces or invited.",
                                ),
                            ).toBeInTheDocument();
                        });
                        it("should warn when a restricted room has no authorised spaces", async () => {
                            vi.spyOn(room.currentState, "getStateEvents").mockReturnValue(
                                unauthorisedRestrictedJoinRule,
                            );
                            dispatchAction();
                            await screen.findByRole("dialog");
                            expect(
                                screen.getByText("This room is private and cannot be rejoined without an invite."),
                            ).toBeInTheDocument();
                        });
                        it("should warn when user is the last admin", async () => {
                            vi.spyOn(room, "getJoinedMembers").mockReturnValue([
                                { powerLevel: 100 } as unknown as MatrixJs.RoomMember,
                                { powerLevel: 0 } as unknown as MatrixJs.RoomMember,
                            ]);
                            vi.spyOn(room, "getMember").mockReturnValue({
                                powerLevel: 100,
                            } as unknown as MatrixJs.RoomMember);
                            dispatchAction();
                            await screen.findByRole("dialog");
                            expect(
                                screen.getByText(
                                    "You're the only administrator in this room. If you leave, nobody will be able to change room settings or take other important actions.",
                                ),
                            ).toBeInTheDocument();
                        });
                        it("should do nothing on cancel", async () => {
                            dispatchAction();
                            const dialog = await screen.findByRole("dialog");
                            fireEvent.click(within(dialog).getByText("Cancel"));

                            await flushPromises();

                            expect(leaveRoomUtils.leaveRoomBehaviour).not.toHaveBeenCalled();
                            expect(defaultDispatcher.dispatch).not.toHaveBeenCalledWith({
                                action: Action.AfterLeaveRoom,
                                room_id: roomId,
                            });
                        });
                        it("should leave room and dispatch after leave action", async () => {
                            dispatchAction();
                            const dialog = await screen.findByRole("dialog");
                            fireEvent.click(within(dialog).getByText("Leave"));

                            await flushPromises();

                            expect(leaveRoomUtils.leaveRoomBehaviour).toHaveBeenCalled();
                            expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                                action: Action.AfterLeaveRoom,
                                room_id: roomId,
                            });
                        });
                    });

                    describe("for a space", () => {
                        const dispatchAction = () =>
                            defaultDispatcher.dispatch({
                                action: "leave_room",
                                room_id: spaceId,
                            });
                        beforeEach(() => {
                            vi.spyOn(spaceRoom.currentState, "getStateEvents").mockReturnValue(publicJoinRule);
                        });
                        it("should launch a confirmation modal", async () => {
                            dispatchAction();
                            const dialog = await screen.findByRole("dialog");
                            expect(dialog).toMatchSnapshot();
                        });
                        it("should warn when space is not public", async () => {
                            vi.spyOn(spaceRoom.currentState, "getStateEvents").mockReturnValue(inviteJoinRule);
                            dispatchAction();
                            await screen.findByRole("dialog");
                            expect(
                                screen.getByText("This space is private and cannot be rejoined without an invite."),
                            ).toBeInTheDocument();
                        });
                        it("should say a restricted space can be rejoined from an authorised space", async () => {
                            vi.spyOn(spaceRoom.currentState, "getStateEvents").mockReturnValue(restrictedJoinRule);
                            dispatchAction();
                            await screen.findByRole("dialog");
                            expect(
                                screen.getByText(
                                    "This space is restricted and cannot be rejoined unless you are in one of its authorised spaces or invited.",
                                ),
                            ).toBeInTheDocument();
                        });
                        it("should warn when a restricted space has no authorised spaces", async () => {
                            vi.spyOn(spaceRoom.currentState, "getStateEvents").mockReturnValue(
                                unauthorisedRestrictedJoinRule,
                            );
                            dispatchAction();
                            await screen.findByRole("dialog");
                            expect(
                                screen.getByText("This space is private and cannot be rejoined without an invite."),
                            ).toBeInTheDocument();
                        });
                    });
                });

                it("should open forward dialog when text message shared", async () => {
                    await getComponentAndWaitForReady();
                    defaultDispatcher.dispatch({ action: Action.Share, format: ShareFormat.Text, msg: "Hello world" });
                    await waitFor(() => {
                        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                            action: Action.OpenForwardDialog,
                            event: expect.any(MatrixEvent),
                            permalinkCreator: null,
                        });
                    });
                    const forwardCall = vi
                        .mocked(defaultDispatcher.dispatch)
                        .mock.calls.find(([call]) => call.action === Action.OpenForwardDialog);

                    const payload = forwardCall?.[0];

                    expect(payload!.event.getContent()).toEqual({
                        msgtype: MatrixJs.MsgType.Text,
                        body: "Hello world",
                    });
                });

                it("should open forward dialog when html message shared", async () => {
                    await getComponentAndWaitForReady();
                    defaultDispatcher.dispatch({ action: Action.Share, format: ShareFormat.Html, msg: "Hello world" });
                    await waitFor(() => {
                        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                            action: Action.OpenForwardDialog,
                            event: expect.any(MatrixEvent),
                            permalinkCreator: null,
                        });
                    });
                    const forwardCall = vi
                        .mocked(defaultDispatcher.dispatch)
                        .mock.calls.find(([call]) => call.action === Action.OpenForwardDialog);

                    const payload = forwardCall?.[0];

                    expect(payload!.event.getContent()).toEqual({
                        msgtype: MatrixJs.MsgType.Text,
                        format: "org.matrix.custom.html",
                        body: expect.stringContaining("Hello world"),
                        formatted_body: expect.stringContaining("Hello world"),
                    });
                });

                it("should open forward dialog when markdown message shared", async () => {
                    await getComponentAndWaitForReady();
                    defaultDispatcher.dispatch({
                        action: Action.Share,
                        format: ShareFormat.Markdown,
                        msg: "Hello *world*",
                    });
                    await waitFor(() => {
                        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                            action: Action.OpenForwardDialog,
                            event: expect.any(MatrixEvent),
                            permalinkCreator: null,
                        });
                    });
                    const forwardCall = vi
                        .mocked(defaultDispatcher.dispatch)
                        .mock.calls.find(([call]) => call.action === Action.OpenForwardDialog);

                    const payload = forwardCall?.[0];

                    expect(payload!.event.getContent()).toEqual({
                        msgtype: MatrixJs.MsgType.Text,
                        format: "org.matrix.custom.html",
                        body: "Hello *world*",
                        formatted_body: "Hello <em>world</em>",
                    });
                });

                it("should strip malicious tags from shared html message", async () => {
                    await getComponentAndWaitForReady();
                    defaultDispatcher.dispatch({
                        action: Action.Share,
                        format: ShareFormat.Html,
                        msg: `evil<script src="http://evil.dummy/bad.js" />`,
                    });
                    await waitFor(() => {
                        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                            action: Action.OpenForwardDialog,
                            event: expect.any(MatrixEvent),
                            permalinkCreator: null,
                        });
                    });
                    const forwardCall = vi
                        .mocked(defaultDispatcher.dispatch)
                        .mock.calls.find(([call]) => call.action === Action.OpenForwardDialog);

                    const payload = forwardCall?.[0];

                    expect(payload!.event.getContent()).toEqual({
                        msgtype: MatrixJs.MsgType.Text,
                        format: "org.matrix.custom.html",
                        body: "evil",
                        formatted_body: "evil",
                    });
                });
            });

            describe("logout", () => {
                let logoutClient!: ReturnType<typeof getMockClientWithEventEmitter>;
                const call1 = { disconnect: vi.fn() } as unknown as Call;
                const call2 = { disconnect: vi.fn() } as unknown as Call;

                const dispatchLogoutAndWait = async (): Promise<void> => {
                    defaultDispatcher.dispatch({
                        action: "logout",
                    });

                    await flushPromises();
                };

                beforeEach(() => {
                    // stub out various cleanup functions
                    vi.spyOn(SDKContextClass.instance.legacyCallHandler, "hangupAllCalls")
                        .mockClear()
                        .mockImplementation(() => {});
                    vi.spyOn(PosthogAnalytics.instance, "logout").mockImplementation(() => {});
                    vi.spyOn(EventIndexPeg, "deleteEventIndex").mockImplementation(async () => {});

                    vi.spyOn(CallStore.instance, "connectedCalls", "get").mockReturnValue(new Set([call1, call2]));

                    mockPlatformPeg({
                        destroyPickleKey: vi.fn(),
                    });

                    logoutClient = getMockClientWithEventEmitter(getMockClientMethods());
                    mockClient = getMockClientWithEventEmitter(getMockClientMethods());
                    mockClient.logout.mockResolvedValue({});
                    mockClient.getDeviceId.mockReturnValue(deviceId);
                    // this is used to create a temporary client to cleanup after logout
                    vi.spyOn(MatrixJs, "createClient").mockClear().mockReturnValue(logoutClient);

                    vi.spyOn(logger, "warn").mockClear();
                });

                it("should hangup all legacy calls", async () => {
                    await getComponentAndWaitForReady();
                    await dispatchLogoutAndWait();
                    expect(SDKContextClass.instance.legacyCallHandler.hangupAllCalls).toHaveBeenCalled();
                });

                it("should disconnect all calls", async () => {
                    await getComponentAndWaitForReady();
                    await dispatchLogoutAndWait();
                    expect(call1.disconnect).toHaveBeenCalled();
                    expect(call2.disconnect).toHaveBeenCalled();
                });

                it("should logout of posthog", async () => {
                    await getComponentAndWaitForReady();
                    await dispatchLogoutAndWait();

                    expect(PosthogAnalytics.instance.logout).toHaveBeenCalled();
                });

                it("should destroy pickle key", async () => {
                    await getComponentAndWaitForReady();
                    await dispatchLogoutAndWait();

                    expect(PlatformPeg.get()!.destroyPickleKey).toHaveBeenCalledWith(userId, deviceId);
                });

                it("should go to welcome", async () => {
                    await getComponentAndWaitForReady();
                    await dispatchLogoutAndWait();

                    expect(defaultProps.onNewScreen).toHaveBeenLastCalledWith("welcome", false);
                });

                it("should go to login if welcome disabled", async () => {
                    await getComponentAndWaitForReady({
                        config: { ...defaultProps.config, embedded_pages: { login_for_welcome: true } },
                    });
                    await dispatchLogoutAndWait();

                    expect(defaultProps.onNewScreen).toHaveBeenLastCalledWith("login", false);
                });

                describe("without delegated auth", () => {
                    it("should call /logout", async () => {
                        await getComponentAndWaitForReady();
                        await dispatchLogoutAndWait();

                        expect(mockClient.logout).toHaveBeenCalledWith(true);
                    });

                    it("should warn and do post-logout cleanup anyway when logout fails", async () => {
                        const error = new Error("test logout failed");
                        mockClient.logout.mockRejectedValue(error);
                        await getComponentAndWaitForReady();
                        await dispatchLogoutAndWait();

                        expect(logger.warn).toHaveBeenCalledWith(
                            "Failed to call logout API: token will not be invalidated",
                            error,
                        );

                        // stuff that happens in onloggedout
                        expect(defaultDispatcher.fire).toHaveBeenCalledWith(Action.OnLoggedOut, true);
                        await waitFor(() => expect(logoutClient.clearStores).toHaveBeenCalled());
                    });

                    it("should do post-logout cleanup", async () => {
                        await getComponentAndWaitForReady();
                        await dispatchLogoutAndWait();

                        // stuff that happens in onloggedout
                        expect(defaultDispatcher.fire).toHaveBeenCalledWith(Action.OnLoggedOut, true);
                        await waitFor(() => expect(EventIndexPeg.deleteEventIndex).toHaveBeenCalled());
                        expect(logoutClient.clearStores).toHaveBeenCalled();
                    });
                });
            });
        });

        describe("unskippable verification", () => {
            beforeEach(() => {
                // Force verification is turned on in settings
                defaultProps.config.force_verification = true;

                // And this device is being force-verified (because it logged in after
                // enforcement was turned on).
                localStorage.setItem("force_verification_on_at_login", "true");

                // lostKeys returns false, meaning there are other devices to verify against
                const realStore = SetupEncryptionStore.sharedInstance();
                vi.spyOn(realStore, "lostKeys").mockReturnValue(false);
            });

            afterEach(() => {
                vi.restoreAllMocks();
                // Reset things back to how they were before we started
                defaultProps.config.force_verification = false;
                localStorage.removeItem("force_verification_on_at_login");
            });

            it("should show the Complete Security screen if unskippable verification is enabled", async () => {
                // Given we have force verification on, and an existing logged-in session
                // that is not verified (see beforeEach())

                // When we render MatrixChat
                getComponent();

                // Then we are asked to verify our device
                await expect(
                    screen.findByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                ).resolves.toBeVisible();

                // Sanity: we are not racing with another screen update, so this heading stays visible
                await expect(
                    screen.findByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                ).resolves.toBeVisible();
            });

            it("should not open app after cancelling device verify if unskippable verification is on", async () => {
                // See https://github.com/element-hq/element-web/issues/29230
                // We used to allow bypassing force verification by choosing "Verify with
                // another device" and not completing the verification.

                // Given we have force verification on, and an existing logged-in session
                // that is not verified (see beforeEach())

                // And our crypto is set up
                mockClient.getCrypto.mockReturnValue(createMockCrypto());

                // And MatrixChat is rendered
                getComponent();

                // When we click "Use another device"
                await screen.findByRole("heading", { name: "Confirm your digital identity", level: 2 });
                const verify = screen.getByRole("button", { name: "Use another device" });
                act(() => verify.click());

                // And close the device verification dialog
                const closeButton = screen.getByRole("button", { name: "Close dialog" });
                act(() => closeButton.click());

                // Then we are not allowed in - we are still being asked to verify
                await expect(
                    screen.findByRole("heading", { name: "Confirm your digital identity", level: 2 }),
                ).resolves.toBeVisible();
            });

            describe("when query params have a loginToken", () => {
                const loginToken = "test-login-token";
                const urlParams = {
                    legacy_sso: {
                        loginToken,
                    },
                };

                let loginClient!: ReturnType<typeof getMockClientWithEventEmitter>;
                const deviceId = "test-device-id";
                const accessToken = "test-access-token";
                const clientLoginResponse = {
                    user_id: userId,
                    device_id: deviceId,
                    access_token: accessToken,
                };

                beforeEach(() => {
                    localStorage.setItem("mx_sso_hs_url", serverConfig.hsUrl);
                    localStorage.setItem("mx_sso_is_url", serverConfig.isUrl);
                    loginClient = getMockClientWithEventEmitter(getMockClientMethods());
                    // this is used to create a temporary client during login
                    vi.spyOn(MatrixJs, "createClient").mockReturnValue(loginClient);

                    loginClient.login.mockClear().mockResolvedValue(clientLoginResponse);
                });

                it("should show the Complete Security screen after OIDC login if unskippable ver. is on", async () => {
                    // Given force_verification is on (outer describe)
                    // And we just logged in via OIDC (inner describe)

                    vi.mocked(loginClient.getCrypto()!.userHasCrossSigningKeys).mockResolvedValue(true);

                    // When we load the page
                    getComponent({ urlParams });

                    defaultDispatcher.dispatch({
                        action: Action.WillStartClient,
                    });
                    // Waiting for login -> startMatrixClient, which can be slow.
                    // Allow more time than the 1s default.
                    await waitFor(
                        () => expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({ action: Action.ClientStarted }),
                        { timeout: 5000 },
                    );

                    // Then we are not allowed in - we are being asked to verify
                    await screen.findByRole("heading", { name: "Confirm your digital identity", level: 2 });
                }, 15000);
            });
        });

        describe("showScreen", () => {
            it("should show the 'share' screen", async () => {
                await getComponent({
                    initialScreenAfterLogin: { screen: "share", params: { msg: "Hello", format: ShareFormat.Text } },
                });

                await waitFor(() => {
                    expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                        action: "share",
                        msg: "Hello",
                        format: ShareFormat.Text,
                    });
                });
            });
        });
    });

    describe("with a soft-logged-out session", () => {
        const mockidb: Record<string, Record<string, string>> = {};

        beforeEach(async () => {
            await populateStorageForSession();
            localStorage.setItem("mx_soft_logout", "true");

            mockClient.loginFlows.mockResolvedValue({ flows: [{ type: "m.login.password" }] });

            vi.spyOn(StorageAccess, "idbLoad").mockImplementation(async (table, key) => {
                const safeKey = Array.isArray(key) ? key[0] : key;
                return mockidb[table]?.[safeKey];
            });
        });

        it("should show the soft-logout page", async () => {
            // XXX This test is strange, it was working with legacy crypto
            // without mocking the following but the initCrypto call was failing
            // but as the exception was swallowed, the test was passing (see in `initClientCrypto`).
            // There are several uses of the peg in the app, so during all these tests you might end-up
            // with a real client instead of the mocked one. Not sure how reliable all these tests are.
            vi.spyOn(MatrixClientPeg, "set");
            vi.spyOn(MatrixClientPeg, "get").mockReturnValue(mockClient);

            const result = getComponent();

            await result.findByText("You're signed out");
            await result.findByLabelText("Language Dropdown");
            expect(result.container).toMatchSnapshot();
        });
    });

    describe("login via key/pass", () => {
        let loginClient!: ReturnType<typeof getMockClientWithEventEmitter>;

        const userName = "ernie";
        const password = "ilovebert";

        const getComponentAndWaitForReady = async (): Promise<RenderResult> => {
            const renderResult = getComponent();
            // wait for welcome page chrome render
            await screen.findByText("Powered by Matrix");

            // go to login page
            act(() =>
                defaultDispatcher.dispatch({
                    action: "start_login",
                }),
            );

            await screen.findByLabelText("Username");

            return renderResult;
        };

        const getComponentAndLogin = async (): Promise<void> => {
            await getComponentAndWaitForReady();

            fireEvent.change(screen.getByLabelText("Username"), { target: { value: userName } });
            fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });

            // sign in button is an input
            fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
        };

        beforeEach(() => {
            loginClient = getMockClientWithEventEmitter(getMockClientMethods());
            // this is used to create a temporary client during login
            // FIXME: except it is *also* used as the permanent client for the rest of the test.
            vi.spyOn(MatrixJs, "createClient").mockClear().mockReturnValue(loginClient);

            loginClient.login.mockClear().mockResolvedValue({
                access_token: "TOKEN",
                device_id: "IMADEVICE",
                user_id: userId,
            });
            loginClient.loginFlows.mockClear().mockResolvedValue({ flows: [{ type: "m.login.password" }] });
        });

        it("should render login page", async () => {
            await getComponentAndWaitForReady();

            expect(screen.getAllByText("Sign in")[0]).toBeInTheDocument();
        });

        describe("post login setup", () => {
            beforeEach(() => {
                const mockCrypto = {
                    getVersion: vi.fn().mockReturnValue("Version 0"),
                    getVerificationRequestsToDeviceInProgress: vi.fn().mockReturnValue([]),
                    getUserDeviceInfo: vi.fn().mockResolvedValue(new Map()),
                    getUserVerificationStatus: vi
                        .fn()
                        .mockResolvedValue(new UserVerificationStatus(false, false, false)),
                    setDeviceIsolationMode: vi.fn(),
                    userHasCrossSigningKeys: vi.fn().mockResolvedValue(false),
                    // This needs to not finish immediately because we need to test the screen appears
                    bootstrapCrossSigning: vi.fn().mockImplementation(() => bootstrapDeferred.promise),
                    resetKeyBackup: vi.fn(),
                    isEncryptionEnabledInRoom: vi.fn().mockResolvedValue(false),
                    checkKeyBackupAndEnable: vi.fn().mockResolvedValue(null),
                    isDehydrationSupported: vi.fn().mockReturnValue(false),
                };
                loginClient.getCrypto.mockReturnValue(mockCrypto as any);
            });

            it("should go straight to logged in view when crypto is not enabled", async () => {
                loginClient.getCrypto.mockReturnValue(undefined);

                await getComponentAndLogin();

                // wait for logged in view to load
                await screen.findByLabelText("User menu");

                expect(screen.getByRole("heading", { name: "Welcome Ernie" })).toBeInTheDocument();
            });

            describe("when user does not have cross signing set up", () => {
                beforeEach(() => {
                    vi.spyOn(loginClient.getCrypto()!, "userHasCrossSigningKeys").mockResolvedValue(false);
                });

                describe("when encryption is force disabled", () => {
                    let unencryptedRoom: Room;
                    let encryptedRoom: Room;

                    beforeEach(() => {
                        unencryptedRoom = new Room("!unencrypted:server.org", loginClient, userId);
                        encryptedRoom = new Room("!encrypted:server.org", loginClient, userId);

                        loginClient.getClientWellKnown.mockReturnValue({
                            "io.element.e2ee": {
                                force_disable: true,
                            },
                        });

                        defaultProps.config.force_verification = false;

                        vi.spyOn(loginClient.getCrypto()!, "isEncryptionEnabledInRoom").mockImplementation(
                            async (roomId: string) => {
                                return roomId === encryptedRoom.roomId;
                            },
                        );
                    });

                    it("should go straight to logged in view when user is not in any encrypted rooms", async () => {
                        loginClient.getRooms.mockReturnValue([unencryptedRoom]);
                        await getComponentAndLogin();

                        // logged in, did not set up keys
                        await expect(screen.findByLabelText("User menu")).resolves.toBeVisible();
                    });

                    it("should go to set up e2e screen when user is in encrypted rooms", async () => {
                        loginClient.getRooms.mockReturnValue([unencryptedRoom, encryptedRoom]);
                        await getComponentAndLogin();
                        // set up keys screen is rendered
                        await expect(screen.findByText("Setting up keys")).resolves.toBeVisible();
                    });
                });

                it("should go to set up e2e screen", async () => {
                    await getComponentAndLogin();

                    // set up keys screen is rendered
                    await screen.findByText("Setting up keys");

                    expect(loginClient.getCrypto()!.userHasCrossSigningKeys).toHaveBeenCalled();
                });
            });

            it("should show complete security screen when user has cross signing set up", async () => {
                vi.spyOn(loginClient.getCrypto()!, "userHasCrossSigningKeys").mockResolvedValue(true);

                await getComponentAndLogin();

                // Complete security begin screen is rendered
                await screen.findByText("Confirm your digital identity");

                expect(loginClient.getCrypto()!.userHasCrossSigningKeys).toHaveBeenCalled();
            });

            it("should set up e2e", async () => {
                await getComponentAndLogin();

                // set up keys screen is rendered
                await screen.findByText("Setting up keys");

                expect(loginClient.getCrypto()!.userHasCrossSigningKeys).toHaveBeenCalled();
            });
        });
    });

    describe("when query params have a loginToken", () => {
        const loginToken = "test-login-token";
        const urlParams = {
            legacy_sso: {
                loginToken,
            },
        };

        let loginClient!: ReturnType<typeof getMockClientWithEventEmitter>;
        const deviceId = "test-device-id";
        const accessToken = "test-access-token";
        const clientLoginResponse = {
            user_id: userId,
            device_id: deviceId,
            access_token: accessToken,
        };

        beforeEach(() => {
            localStorage.setItem("mx_sso_hs_url", serverConfig.hsUrl);
            localStorage.setItem("mx_sso_is_url", serverConfig.isUrl);
            loginClient = getMockClientWithEventEmitter(getMockClientMethods());
            // this is used to create a temporary client during login
            vi.spyOn(MatrixJs, "createClient").mockReturnValue(loginClient);

            loginClient.login.mockClear().mockResolvedValue(clientLoginResponse);
        });

        it("should show an error dialog when no homeserver is found in local storage", async () => {
            localStorage.removeItem("mx_sso_hs_url");
            const localStorageGetSpy = vi.spyOn(localStorage, "getItem");
            getComponent({ urlParams });
            await flushPromises();

            expect(localStorageGetSpy).toHaveBeenCalledWith("mx_sso_hs_url");
            expect(localStorageGetSpy).toHaveBeenCalledWith("mx_sso_is_url");

            const dialog = await screen.findByRole("dialog");

            // warning dialog
            expect(
                within(dialog).getByText(
                    "We asked the browser to remember which account provider you use to let you sign in, " +
                        "but unfortunately your browser has forgotten it. Go to the sign in page and try again.",
                ),
            ).toBeInTheDocument();
        });

        it("should attempt token login", async () => {
            getComponent({ urlParams });
            await flushPromises();

            expect(loginClient.login).toHaveBeenCalledWith("m.login.token", {
                initial_device_display_name: undefined,
                token: loginToken,
            });
        });

        it("should call onTokenLoginCompleted", async () => {
            const onTokenLoginCompleted = vi.fn();
            getComponent({ urlParams, onTokenLoginCompleted });

            await waitFor(() => expect(onTokenLoginCompleted).toHaveBeenCalled());
        });

        describe("when login fails", () => {
            beforeEach(() => {
                loginClient.login.mockRejectedValue(new Error("oups"));
            });
            it("should show a dialog", async () => {
                getComponent({ urlParams });

                await flushPromises();

                const dialog = await screen.findByRole("dialog");

                // warning dialog
                expect(within(dialog).getByText("Something went wrong. Please try again later.")).toBeInTheDocument();
            });

            it("should not clear storage", async () => {
                getComponent({ urlParams });

                await flushPromises();

                expect(loginClient.clearStores).not.toHaveBeenCalled();
            });
        });

        describe("when login succeeds", () => {
            beforeEach(() => {
                vi.spyOn(StorageAccess, "idbLoad").mockImplementation(
                    async (_table: string, key: string | string[]) => {
                        if (key === "mx_access_token") {
                            return accessToken as any;
                        }
                    },
                );
            });

            it("should clear storage", async () => {
                const localStorageClearSpy = vi.spyOn(localStorage, "clear");

                getComponent({ urlParams });

                // just check we called the clearStorage function
                await waitFor(() => expect(loginClient.clearStores).toHaveBeenCalled());
                expect(localStorage.getItem("mx_sso_hs_url")).toBe(null);
                expect(localStorageClearSpy).toHaveBeenCalled();
            });

            it("should persist login credentials", async () => {
                getComponent({ urlParams });

                await waitFor(() => expect(localStorage.getItem("mx_hs_url")).toEqual(serverConfig.hsUrl));
                expect(localStorage.getItem("mx_user_id")).toEqual(userId);
                expect(localStorage.getItem("mx_has_access_token")).toEqual("true");
                expect(localStorage.getItem("mx_device_id")).toEqual(deviceId);
            });

            it("should set fresh login flag in session storage", async () => {
                const sessionStorageSetSpy = vi.spyOn(sessionStorage, "setItem");
                getComponent({ urlParams });

                await waitFor(() => expect(sessionStorageSetSpy).toHaveBeenCalledWith("mx_fresh_login", "true"));
            });

            it("should override hsUrl in creds when login response wellKnown differs from config", async () => {
                const hsUrlFromWk = "https://hsfromwk.org";
                const loginResponseWithWellKnown = {
                    ...clientLoginResponse,
                    well_known: {
                        "m.homeserver": {
                            base_url: hsUrlFromWk,
                        },
                    },
                };
                loginClient.login.mockResolvedValue(loginResponseWithWellKnown);
                getComponent({ urlParams });

                await waitFor(() => expect(localStorage.getItem("mx_hs_url")).toEqual(hsUrlFromWk));
            });

            it("should continue to post login setup when no session is found in local storage", async () => {
                getComponent({ urlParams });
                defaultDispatcher.dispatch({
                    action: Action.WillStartClient,
                });

                // set up keys screen is rendered
                expect(await screen.findByText("Setting up keys")).toBeInTheDocument();
            });
        });
    });

    describe("automatic SSO selection", () => {
        let ssoClient: ReturnType<typeof getMockClientWithEventEmitter>;
        let hrefSetter: Mocked<(href: string) => void>;
        beforeEach(() => {
            ssoClient = getMockClientWithEventEmitter({
                ...getMockClientMethods(),
                getHomeserverUrl: vi.fn().mockReturnValue("matrix.example.com"),
                getIdentityServerUrl: vi.fn().mockReturnValue("ident.example.com"),
                getSsoLoginUrl: vi.fn().mockReturnValue("http://my-sso-url"),
            });
            // this is used to create a temporary client to cleanup after logout
            vi.spyOn(MatrixJs, "createClient").mockClear().mockReturnValue(ssoClient);
            mockPlatformPeg();
            // Ensure we don't have a client peg as we aren't logged in.
            unmockClientPeg();

            hrefSetter = vi.fn();
            const originalHref = window.location.href.toString();
            Object.defineProperty(window, "location", {
                value: {
                    get href() {
                        return originalHref;
                    },
                    set href(href) {
                        hrefSetter(href);
                    },
                },
                writable: true,
            });
        });

        it("should automatically setup and redirect to SSO login", async () => {
            getComponent({
                initialScreenAfterLogin: {
                    screen: "start_sso",
                    params: {},
                },
            });

            await waitFor(() =>
                expect(ssoClient.getSsoLoginUrl).toHaveBeenCalledWith("http://localhost/", "sso", undefined, undefined),
            );
            expect(window.localStorage.getItem(SSO_HOMESERVER_URL_KEY)).toEqual("matrix.example.com");
            expect(window.localStorage.getItem(SSO_ID_SERVER_URL_KEY)).toEqual("ident.example.com");
            expect(hrefSetter).toHaveBeenCalledWith("http://my-sso-url");
        });

        it("should automatically setup and redirect to CAS login", async () => {
            getComponent({
                initialScreenAfterLogin: {
                    screen: "start_cas",
                    params: {},
                },
            });

            await waitFor(() =>
                expect(ssoClient.getSsoLoginUrl).toHaveBeenCalledWith("http://localhost/", "cas", undefined, undefined),
            );
            expect(window.localStorage.getItem(SSO_HOMESERVER_URL_KEY)).toEqual("matrix.example.com");
            expect(window.localStorage.getItem(SSO_ID_SERVER_URL_KEY)).toEqual("ident.example.com");
            expect(hrefSetter).toHaveBeenCalledWith("http://my-sso-url");
        });
    });

    describe("Multi-tab lockout", () => {
        beforeEach(() => {
            mockPlatformPeg();
            vi.doUnmock("../../utils/SessionLock.ts");
        });

        afterEach(() => {
            Lifecycle.setSessionLockNotStolen();
        });

        // Flaky test, see https://github.com/element-hq/element-web/issues/30337
        it("waits for other tab to stop during startup", async () => {
            vi.spyOn(Lifecycle, "attemptDelegatedAuthLogin");

            // simulate an active window
            localStorage.setItem("react_sdk_session_lock_ping", String(Date.now()));

            const rendered = getComponent({});
            await flushPromises();
            expect(rendered.container).toMatchSnapshot();

            // user confirms
            rendered.getByRole("button", { name: "Continue" }).click();
            await flushPromises();

            // we should have claimed the session, but gone no further
            expect(Lifecycle.attemptDelegatedAuthLogin).not.toHaveBeenCalled();
            const sessionId = localStorage.getItem("react_sdk_session_lock_claimant");
            expect(sessionId).toEqual(expect.stringMatching(/./));
            expect(rendered.container).toMatchSnapshot();

            // the other tab shuts down
            localStorage.removeItem("react_sdk_session_lock_ping");
            // fire the storage event manually, because writes to localStorage from the same javascript context don't
            // fire it automatically
            window.dispatchEvent(new StorageEvent("storage", { key: "react_sdk_session_lock_ping" }));

            // startup continues
            await flushPromises();
            expect(Lifecycle.attemptDelegatedAuthLogin).toHaveBeenCalled();

            // should just show the welcome screen
            await rendered.findByText("Welcome to Test");
            await rendered.findByLabelText("Language Dropdown");
            expect(rendered.container).toMatchSnapshot();
        });

        describe("shows the lockout page when a second tab opens", () => {
            beforeEach(() => {
                // make sure we start from a clean DOM for each of these tests
                document.body.replaceChildren();
                // use the MockPlatform
                mockPlatformPeg();
            });

            async function simulateSessionLockClaim() {
                localStorage.setItem("react_sdk_session_lock_claimant", "testtest");
                await act(() =>
                    window.dispatchEvent(new StorageEvent("storage", { key: "react_sdk_session_lock_claimant" })),
                );
            }

            it("after a session is restored", async () => {
                await populateStorageForSession();

                const client = getMockClientWithEventEmitter(getMockClientMethods());
                vi.spyOn(MatrixJs, "createClient").mockReturnValue(client);

                const rendered = getComponent({});
                await rendered.findByText("Welcome Ernie");

                // we're now at the welcome page. Another session wants the lock...
                await simulateSessionLockClaim();
                await flushPromises();
                expect(rendered.container).toMatchSnapshot();
            });

            it("while we were waiting for the lock ourselves", async () => {
                // simulate there already being one session
                localStorage.setItem("react_sdk_session_lock_ping", String(Date.now()));

                const rendered = getComponent({});
                await flushPromises();

                // user confirms continue
                rendered.getByRole("button", { name: "Continue" }).click();
                await flushPromises();
                expect(rendered.getByTestId("spinner")).toBeInTheDocument();

                // now a third session starts
                await simulateSessionLockClaim();
                await flushPromises();
                expect(rendered.container).toMatchSnapshot();
            });

            it("while we are checking the sync store", async () => {
                const rendered = getComponent({});
                expect(rendered.getByTestId("spinner")).toBeInTheDocument();

                // now a third session starts
                await simulateSessionLockClaim();
                await flushPromises();
                expect(rendered.container).toMatchSnapshot();
            });

            it("during crypto init", async () => {
                await populateStorageForSession();

                const client = new MockClientWithEventEmitter({
                    ...getMockClientMethods(),
                }) as unknown as Mocked<MatrixClient>;
                vi.spyOn(MatrixJs, "createClient").mockReturnValue(client);

                // intercept initCrypto and have it block until we complete the deferred
                const initCryptoCompleteDefer = Promise.withResolvers<void>();
                const initCryptoCalled = new Promise<void>((resolve) => {
                    client.initRustCrypto.mockImplementation(() => {
                        resolve();
                        return initCryptoCompleteDefer.promise;
                    });
                });

                const rendered = getComponent({});
                await initCryptoCalled;
                console.log("initCrypto called");

                await simulateSessionLockClaim();
                await flushPromises();

                // now we should see the error page
                rendered.getByText("Test is connected in another tab");

                // let initCrypto complete, and check we don't get a modal
                initCryptoCompleteDefer.resolve();
                await sleep(10); // Modals take a few ms to appear
                expect(document.body).toMatchSnapshot();
            });
        });
    });

    describe("mobile registration", () => {
        const getComponentAndWaitForReady = async (): Promise<RenderResult> => {
            const renderResult = getComponent();
            // wait for welcome page chrome render
            await screen.findByText("Powered by Matrix");

            // go to mobile_register page
            defaultDispatcher.dispatch({
                action: "start_mobile_registration",
            });

            return renderResult;
        };

        const enabledMobileRegistration = (): void => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName): any => {
                if (settingName === "Registration.mobileRegistrationHelper") return true;
                if (settingName === UIFeature.Registration) return true;
            });
        };

        it("should render welcome screen if mobile registration is not enabled in settings", async () => {
            await getComponentAndWaitForReady();

            await expect(screen.findByText("Powered by Matrix")).resolves.toBeVisible();
        });

        it("should render mobile registration", async () => {
            enabledMobileRegistration();

            await getComponentAndWaitForReady();
            await flushPromises();

            expect(screen.getByTestId("mobile-register")).toBeInTheDocument();
        });
    });

    describe("when key backup failed", () => {
        it("should not show a dialog when a new backup is in place", async () => {
            const spy = vi.spyOn(Modal, "createDialog");
            vi.spyOn(mockClient.getCrypto()!, "getActiveSessionBackupVersion").mockResolvedValue("version");

            getComponent({});
            defaultDispatcher.dispatch({
                action: Action.WillStartClient,
            });
            await flushPromises();
            mockClient.emit(CryptoEvent.KeyBackupFailed, "error code");
            await flushPromises();

            expect(spy).not.toHaveBeenCalled();
        });

        it("should show the recovery method removed dialog", async () => {
            const spy = vi.spyOn(Modal, "createDialog");
            getComponent({});
            defaultDispatcher.dispatch({
                action: Action.WillStartClient,
            });
            await flushPromises();
            mockClient.emit(CryptoEvent.KeyBackupFailed, "error code");
            await waitFor(() =>
                expect(spy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        _payload: expect.objectContaining({ _result: expect.objectContaining({ __test: true }) }),
                    }),
                ),
            );
        });
    });

    describe("blacklistUnverifiedDevices settings", () => {
        beforeEach(async () => {
            mockPlatformPeg();
            getComponent({});
            // Force a client start manually to avoid needing to go through the login flow.
            defaultDispatcher.dispatch({
                action: Action.ClientStarted,
            });
            await flushPromises();
        });

        afterEach(() => {
            SettingsStore.reset();
        });

        it("should ignore room-device-level blacklistUnverifiedDevices updates", async () => {
            // Set the blacklist toggle at a room-specific level ...
            await SettingsStore.setValue(
                "blacklistUnverifiedDevices",
                "!room:example.com",
                SettingLevel.ROOM_DEVICE,
                true,
            );
            // ... which SHOULD NOT affect the global blacklist property.
            expect(mockClient.getCrypto()!.globalBlacklistUnverifiedDevices).toBeFalsy();
        }, 10e3);

        it("should update globalBlacklistUnverifiedDevices on device-level updates", async () => {
            // Set the blacklist toggle at a device level ...
            await SettingsStore.setValue("blacklistUnverifiedDevices", null, SettingLevel.DEVICE, true);
            // shich SHOULD affect the global blacklist property.
            expect(mockClient.getCrypto()!.globalBlacklistUnverifiedDevices).toBeTruthy();
        }, 10e3);
    });
});
