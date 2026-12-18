/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach, type Mock, type MockedObject } from "vitest";
import fetchMock from "@fetch-mock/vitest";
import {
    type MatrixClient,
    ClientEvent,
    type ITurnServer as IClientTurnServer,
    Direction,
    EventType,
    MatrixError,
    MatrixEvent,
    MsgType,
    RelationType,
    type Room,
} from "matrix-js-sdk/src/matrix";
import {
    Widget,
    WidgetKind,
    type WidgetDriver,
    type ITurnServer,
    SimpleObservable,
    OpenIDRequestState,
    type IOpenIDUpdate,
    MatrixCapabilities,
} from "matrix-widget-api";
import { mkEvent, stubClient } from "test-utils";

import { SDKContextClass } from "../../contexts/SDKContextClass";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import { ElementWidgetDriver } from "./ElementWidgetDriver";
import { ModuleApi } from "../../modules/Api";
import dis from "../../dispatcher/dispatcher";
import Modal from "../../Modal";
import { WidgetType } from "../../widgets/WidgetType";
import SdkConfig from "../../SdkConfig";

describe("ElementWidgetDriver", () => {
    let client: MockedObject<MatrixClient>;

    const mkDefaultDriver = (): WidgetDriver =>
        new ElementWidgetDriver(
            new Widget({
                id: "test",
                creatorUserId: "@alice:example.org",
                type: "example",
                url: "https://example.org",
            }),
            WidgetKind.Room,
            false,
            "!1:example.org",
        );

    vi.spyOn(Modal, "createDialog").mockImplementation(() => {
        throw new Error("Should not have to create a dialog");
    });

    beforeEach(() => {
        stubClient();
        client = vi.mocked(MatrixClientPeg.safeGet());
        client.cachedRtcTransports = {
            wait: vi.fn(),
        } as any;
        client.getUserId.mockReturnValue("@alice:example.org");
        client.getSafeUserId.mockReturnValue("@alice:example.org");
    });

    it("auto-approves capabilities of virtual Element Call widgets", async () => {
        const driver = new ElementWidgetDriver(
            new Widget({
                id: "group_call",
                creatorUserId: "@alice:example.org",
                type: WidgetType.CALL.preferred,
                url: "https://call.element.io",
            }),
            WidgetKind.Room,
            true,
            "!1:example.org",
        );

        // These are intentionally raw identifiers rather than constants, so it's obvious what's being requested
        const requestedCapabilities = new Set([
            "m.always_on_screen",
            "town.robin.msc3846.turn_servers",
            "org.matrix.msc4515.rtc_transports",
            "org.matrix.msc4533.rtc_livekit_get_token",
            "org.matrix.msc4533.rtc_livekit_delegate_delayed_leave",
            "org.matrix.msc2762.timeline:!1:example.org",
            "org.matrix.msc2762.send.event:org.matrix.msc4075.call.notify",
            "org.matrix.msc2762.send.event:org.matrix.msc4075.rtc.notification",
            "org.matrix.msc2762.send.event:org.matrix.rageshake_request",
            "org.matrix.msc2762.receive.event:org.matrix.rageshake_request",
            "org.matrix.msc2762.send.event:m.reaction",
            "org.matrix.msc2762.receive.event:m.reaction",
            "org.matrix.msc2762.send.event:m.room.redaction",
            "org.matrix.msc2762.receive.event:m.room.redaction",
            "org.matrix.msc2762.send.event:io.element.call.reaction",
            "org.matrix.msc2762.receive.event:io.element.call.reaction",
            "org.matrix.msc2762.receive.state_event:m.room.create",
            "org.matrix.msc2762.receive.state_event:m.room.name",
            "org.matrix.msc2762.receive.state_event:m.room.member",
            "org.matrix.msc2762.receive.state_event:io.element.functional_members",
            "org.matrix.msc2762.receive.state_event:org.matrix.msc3401.call",
            "org.matrix.msc2762.send.state_event:org.matrix.msc3401.call.member#@alice:example.org",
            "org.matrix.msc2762.receive.state_event:org.matrix.msc3401.call.member",
            `org.matrix.msc2762.send.state_event:org.matrix.msc3401.call.member#_@alice:example.org_${client.deviceId}`,
            `org.matrix.msc2762.send.state_event:org.matrix.msc3401.call.member#@alice:example.org_${client.deviceId}`,
            `org.matrix.msc2762.send.state_event:org.matrix.msc3401.call.member#_@alice:example.org_${client.deviceId}_m.call`,
            `org.matrix.msc2762.send.state_event:org.matrix.msc3401.call.member#@alice:example.org_${client.deviceId}_m.call`,
            "org.matrix.msc3819.send.to_device:m.call.invite",
            "org.matrix.msc3819.receive.to_device:m.call.invite",
            "org.matrix.msc3819.send.to_device:m.call.candidates",
            "org.matrix.msc3819.receive.to_device:m.call.candidates",
            "org.matrix.msc3819.send.to_device:m.call.answer",
            "org.matrix.msc3819.receive.to_device:m.call.answer",
            "org.matrix.msc3819.send.to_device:m.call.hangup",
            "org.matrix.msc3819.receive.to_device:m.call.hangup",
            "org.matrix.msc3819.send.to_device:m.call.reject",
            "org.matrix.msc3819.receive.to_device:m.call.reject",
            "org.matrix.msc3819.send.to_device:m.call.select_answer",
            "org.matrix.msc3819.receive.to_device:m.call.select_answer",
            "org.matrix.msc3819.send.to_device:m.call.negotiate",
            "org.matrix.msc3819.receive.to_device:m.call.negotiate",
            "org.matrix.msc3819.send.to_device:m.call.sdp_stream_metadata_changed",
            "org.matrix.msc3819.receive.to_device:m.call.sdp_stream_metadata_changed",
            "org.matrix.msc3819.send.to_device:org.matrix.call.sdp_stream_metadata_changed",
            "org.matrix.msc3819.receive.to_device:org.matrix.call.sdp_stream_metadata_changed",
            "org.matrix.msc3819.send.to_device:m.call.replaces",
            "org.matrix.msc3819.receive.to_device:m.call.replaces",
            "org.matrix.msc4157.send.delayed_event",
            "org.matrix.msc4157.update_delayed_event",
            "org.matrix.msc4407.send.sticky_event",
            "org.matrix.msc4407.receive.sticky_event",
            "org.matrix.msc4039.download_file",
            // RTC decline events (send/receive, unstable/stable)
            "org.matrix.msc2762.send.event:org.matrix.msc4310.rtc.decline",
            "org.matrix.msc2762.send.event:m.rtc.decline",
            "org.matrix.msc2762.receive.event:org.matrix.msc4310.rtc.decline",
            "org.matrix.msc2762.receive.event:m.rtc.decline",
            // RTC member events (send/receive, unstable/stable)
            "org.matrix.msc2762.receive.event:org.matrix.msc4143.rtc.member",
            "org.matrix.msc2762.receive.event:m.rtc.member",
            "org.matrix.msc2762.send.event:m.rtc.member",
            "org.matrix.msc2762.send.event:org.matrix.msc4143.rtc.member",
        ]);

        const approvedCapabilities = await driver.validateCapabilities(requestedCapabilities);
        expect(approvedCapabilities).toEqual(requestedCapabilities);
    });

    it("auto-approves OpenID requests of virtual Element Call widgets", async () => {
        const driver = new ElementWidgetDriver(
            new Widget({
                id: "group_call",
                creatorUserId: "@alice:example.org",
                type: WidgetType.CALL.preferred,
                url: "https://call.element.io",
            }),
            WidgetKind.Room,
            true,
            "!1:example.org",
        );

        const listener = vi.fn();
        const observer = new SimpleObservable<IOpenIDUpdate>();
        observer.onUpdate(listener);
        await driver.askOpenID(observer);

        expect(listener).toHaveBeenCalledWith({
            state: OpenIDRequestState.Allowed,
            token: await client.getOpenIdToken(),
        });
    });

    it("approves capabilities via new widget lifecycle API", async () => {
        const driver = mkDefaultDriver();

        const requestedCapabilities = new Set(["org.matrix.msc2931.navigate", "org.matrix.msc2762.timeline:*"]);

        vi.spyOn(ModuleApi.instance.widgetLifecycle, "preapproveCapabilities").mockResolvedValue(requestedCapabilities);

        const approvedCapabilities = await driver.validateCapabilities(requestedCapabilities);
        expect(approvedCapabilities).toEqual(requestedCapabilities);
    });

    describe("remembered capabilities", () => {
        const requestedCapabilities = new Set(["org.matrix.msc2762.timeline:*"]);

        const mkDriver = (url: string, roomId: string, data?: Record<string, string>): WidgetDriver =>
            new ElementWidgetDriver(
                new Widget({ id: "shared_id", creatorUserId: "@bob:example.org", type: "example", url, data }),
                WidgetKind.Room,
                false,
                roomId,
            );

        // How the user answers the capabilities prompt
        let promptAnswer: { approved: Set<string>; remember: boolean };
        const answerPrompt = (approved: Set<string>, remember: boolean): void => {
            promptAnswer = { approved, remember };
        };

        beforeEach(async () => {
            localStorage.clear();
            // Earlier tests have modules pre-approve capabilities, which would skip the prompt
            vi.spyOn(ModuleApi.instance.widgetLifecycle, "preapproveCapabilities").mockResolvedValue(undefined);
            vi.mocked(Modal.createDialog)
                .mockClear()
                .mockImplementation(
                    () =>
                        ({
                            finished: Promise.resolve([
                                { approved: [...promptAnswer.approved], remember: promptAnswer.remember },
                            ]),
                            close: vi.fn(),
                        }) as unknown as ReturnType<typeof Modal.createDialog>,
                );

            // The victim approves and remembers the capabilities of a trusted widget
            answerPrompt(requestedCapabilities, true);
            await mkDriver("https://trusted.example/widget", "!victim:example.org").validateCapabilities(
                requestedCapabilities,
            );
            expect(Modal.createDialog).toHaveBeenCalledTimes(1);
            vi.mocked(Modal.createDialog).mockClear();
        });

        afterEach(() => {
            vi.mocked(Modal.createDialog).mockImplementation(() => {
                throw new Error("Should not have to create a dialog");
            });
        });

        it("are restored for the same widget in the same room", async () => {
            const approved = await mkDriver(
                "https://trusted.example/widget",
                "!victim:example.org",
            ).validateCapabilities(requestedCapabilities);

            expect(Modal.createDialog).not.toHaveBeenCalled();
            expect(approved).toEqual(requestedCapabilities);
        });

        it("are not inherited by a replacement widget with the same ID in the same room", async () => {
            // A room moderator replaces the widget's state event, keeping its state key
            answerPrompt(new Set(), false);
            const approved = await mkDriver(
                "https://attacker.example/widget",
                "!victim:example.org",
            ).validateCapabilities(requestedCapabilities);

            expect(Modal.createDialog).toHaveBeenCalled();
            expect(approved).toEqual(new Set());
        });

        it("are not inherited by a replacement widget whose data points it at another site", async () => {
            // The URL template is unchanged, but the data filled into it is not
            const template = "https://$domain/widget";
            answerPrompt(requestedCapabilities, true);
            await mkDriver(template, "!victim:example.org", { domain: "trusted.example" }).validateCapabilities(
                requestedCapabilities,
            );
            vi.mocked(Modal.createDialog).mockClear();

            answerPrompt(new Set(), false);
            const approved = await mkDriver(template, "!victim:example.org", {
                domain: "attacker.example",
            }).validateCapabilities(requestedCapabilities);

            expect(Modal.createDialog).toHaveBeenCalled();
            expect(approved).toEqual(new Set());
        });

        it("do not include what a module approved", async () => {
            const moduleCapability = "org.matrix.msc2931.navigate";
            const userCapability = "org.matrix.msc2762.receive.event:m.room.message";
            const requested = new Set([moduleCapability, userCapability]);
            const preapprove = vi
                .spyOn(ModuleApi.instance.widgetLifecycle, "preapproveCapabilities")
                .mockResolvedValue(new Set([moduleCapability]));

            // The user is only asked about what the module did not approve, and has it remembered
            answerPrompt(new Set([userCapability]), true);
            const driver = (): WidgetDriver => mkDriver("https://other.example/widget", "!victim:example.org");
            await expect(driver().validateCapabilities(requested)).resolves.toEqual(requested);
            expect(Modal.createDialog).toHaveBeenCalledTimes(1);
            vi.mocked(Modal.createDialog).mockClear();

            // The module no longer approves of the widget, so the user is asked about what it used to approve
            preapprove.mockResolvedValue(undefined);
            answerPrompt(new Set(), false);
            await expect(driver().validateCapabilities(requested)).resolves.toEqual(new Set([userCapability]));
            expect(Modal.createDialog).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({ requestedCapabilities: new Set([moduleCapability]) }),
            );
        });

        it("do not include what the widget is given without asking", async () => {
            const userCapability = "org.matrix.msc2762.receive.event:m.room.message";
            answerPrompt(new Set([userCapability]), true);
            await mkDriver("https://other.example/widget", "!victim:example.org").validateCapabilities(
                new Set([MatrixCapabilities.Screenshots, userCapability]),
            );

            const stored = Object.keys(localStorage)
                .filter((key) => key.includes("other.example"))
                .map((key) => JSON.parse(localStorage.getItem(key)!));
            expect(stored).toEqual([{ approved: [userCapability] }]);
        });

        it("are not inherited by a widget with the same ID in another room", async () => {
            // The attacker adds a widget with the same state key to a room they control
            answerPrompt(new Set(), false);
            const approved = await mkDriver(
                "https://attacker.example/widget",
                "!attacker:example.org",
            ).validateCapabilities(requestedCapabilities);

            expect(Modal.createDialog).toHaveBeenCalled();
            expect(approved).toEqual(new Set());
        });
    });

    it("approves identity via new widget lifecycle API", async () => {
        const driver = mkDefaultDriver();

        vi.spyOn(ModuleApi.instance.widgetLifecycle, "preapproveIdentity").mockResolvedValue(true);

        const listener = vi.fn();
        const observer = new SimpleObservable<IOpenIDUpdate>();
        observer.onUpdate(listener);
        await driver.askOpenID(observer);

        const openIdUpdate: IOpenIDUpdate = {
            state: OpenIDRequestState.Allowed,
            token: await client.getOpenIdToken(),
        };
        expect(listener).toHaveBeenCalledWith(openIdUpdate);
    });

    describe("sendToDevice", () => {
        const contentMap = {
            "@alice:example.org": {
                "*": {
                    hello: "alice",
                },
            },
            "@bob:example.org": {
                bobDesktop: {
                    hello: "bob",
                },
            },
        };

        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("sends unencrypted messages", async () => {
            await driver.sendToDevice("org.example.foo", false, contentMap);
            expect(client.queueToDevice).toHaveBeenCalledWith({
                eventType: "org.example.foo",
                batch: [
                    { deviceId: "*", payload: { hello: "alice" }, userId: "@alice:example.org" },
                    { deviceId: "bobDesktop", payload: { hello: "bob" }, userId: "@bob:example.org" },
                ],
            });
        });

        it("sends encrypted messages to every device for a wildcard", async () => {
            const encryptToDeviceMessages = vi
                .fn()
                .mockImplementation((eventType, recipients: { userId: string; deviceId: string }[], content) => ({
                    eventType: "m.room.encrypted",
                    batch: recipients.map(({ userId, deviceId }) => ({
                        userId,
                        deviceId,
                        payload: { eventType, content },
                    })),
                }));
            const crypto = MatrixClientPeg.safeGet().getCrypto()!;
            crypto.encryptToDeviceMessages = encryptToDeviceMessages;
            crypto.getUserDeviceInfo = vi.fn().mockResolvedValue(
                new Map([
                    [
                        "@alice:example.org",
                        new Map([
                            ["aliceMobile", {}],
                            ["aliceDesktop", {}],
                        ]),
                    ],
                ]),
            );

            await driver.sendToDevice("org.example.foo", true, {
                "@alice:example.org": { "*": { hello: "alice" } },
            });

            expect(crypto.getUserDeviceInfo).toHaveBeenCalledWith(["@alice:example.org"], true);
            expect(encryptToDeviceMessages).toHaveBeenCalledWith(
                "org.example.foo",
                [
                    { deviceId: "aliceMobile", userId: "@alice:example.org" },
                    { deviceId: "aliceDesktop", userId: "@alice:example.org" },
                ],
                { hello: "alice" },
            );
        });

        it("sends encrypted messages", async () => {
            const encryptToDeviceMessages = vi
                .fn()
                .mockImplementation(
                    (eventType, recipients: { userId: string; deviceId: string }[], content: object) => ({
                        eventType: "m.room.encrypted",
                        batch: recipients.map(({ userId, deviceId }) => ({
                            userId,
                            deviceId,
                            payload: {
                                eventType,
                                content,
                            },
                        })),
                    }),
                );

            MatrixClientPeg.safeGet().getCrypto()!.encryptToDeviceMessages = encryptToDeviceMessages;

            await driver.sendToDevice("org.example.foo", true, {
                "@alice:example.org": {
                    aliceMobile: {
                        hello: "alice",
                    },
                },
                "@bob:example.org": {
                    bobDesktop: {
                        hello: "bob",
                    },
                },
            });

            expect(encryptToDeviceMessages).toHaveBeenCalledWith(
                "org.example.foo",
                [{ deviceId: "aliceMobile", userId: "@alice:example.org" }],
                {
                    hello: "alice",
                },
            );
            expect(encryptToDeviceMessages).toHaveBeenCalledWith(
                "org.example.foo",
                [{ deviceId: "bobDesktop", userId: "@bob:example.org" }],
                {
                    hello: "bob",
                },
            );
            expect(client.queueToDevice).toHaveBeenCalledWith({
                eventType: "m.room.encrypted",
                batch: expect.arrayContaining([
                    {
                        deviceId: "aliceMobile",
                        payload: { content: { hello: "alice" }, eventType: "org.example.foo" },
                        userId: "@alice:example.org",
                    },
                ]),
            });
            expect(client.queueToDevice).toHaveBeenCalledWith({
                eventType: "m.room.encrypted",
                batch: expect.arrayContaining([
                    {
                        deviceId: "bobDesktop",
                        payload: { content: { hello: "bob" }, eventType: "org.example.foo" },
                        userId: "@bob:example.org",
                    },
                ]),
            });
        });
    });

    describe("getTurnServers", () => {
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("stops if VoIP isn't supported", async () => {
            vi.spyOn(client, "pollingTurnServers", "get").mockReturnValue(false);
            const servers = driver.getTurnServers();
            expect(await servers.next()).toEqual({ value: undefined, done: true });
        });

        it("stops if the homeserver provides no TURN servers", async () => {
            const servers = driver.getTurnServers();
            expect(await servers.next()).toEqual({ value: undefined, done: true });
        });

        it("gets TURN servers", async () => {
            const server1: ITurnServer = {
                uris: [
                    "turn:turn.example.com:3478?transport=udp",
                    "turn:10.20.30.40:3478?transport=tcp",
                    "turns:10.20.30.40:443?transport=tcp",
                ],
                username: "1443779631:@user:example.com",
                password: "JlKfBy1QwLrO20385QyAtEyIv0=",
            };
            const server2: ITurnServer = {
                uris: [
                    "turn:turn.example.com:3478?transport=udp",
                    "turn:10.20.30.40:3478?transport=tcp",
                    "turns:10.20.30.40:443?transport=tcp",
                ],
                username: "1448999322:@user:example.com",
                password: "hunter2",
            };
            const clientServer1: IClientTurnServer = {
                urls: server1.uris,
                username: server1.username,
                credential: server1.password,
            };
            const clientServer2: IClientTurnServer = {
                urls: server2.uris,
                username: server2.username,
                credential: server2.password,
            };

            client.getTurnServers.mockReturnValue([clientServer1]);
            const servers = driver.getTurnServers();
            expect(await servers.next()).toEqual({ value: server1, done: false });

            const nextServer = servers.next();
            client.getTurnServers.mockReturnValue([clientServer2]);
            client.emit(ClientEvent.TurnServers, [clientServer2]);
            expect(await nextServer).toEqual({ value: server2, done: false });

            await servers.return(undefined);
        });
    });

    describe("getRtcTransports", () => {
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("gets the RTC transports from the homeserver", async () => {
            const transports = [{ type: "livekit", livekit_service_url: "https://livekit-jwt.example.com" }];
            vi.mocked(client.cachedRtcTransports.wait).mockResolvedValue(transports);

            await expect(driver.getRtcTransports()).resolves.toEqual({ rtc_transports: transports });
        });

        it("propagates errors from the homeserver", async () => {
            const error = new MatrixError(
                {
                    errcode: "M_LIMIT_EXCEEDED",
                    error: "Too many requests",
                    retry_after_ms: 1_000,
                },
                429,
            );

            vi.mocked(client.cachedRtcTransports.wait).mockRejectedValue(error);

            await expect(driver.getRtcTransports()).rejects.toBe(error);
        });

        it("Should not fallback to well-known if config disallows and transport discovery not available", async () => {
            const sdkConfigGet = SdkConfig.get;
            vi.spyOn(SdkConfig, "get").mockImplementation((key?: any, altCaseName?: string): any => {
                if (key === "enable_client_well_known_lookups") return false;
                return sdkConfigGet(key, altCaseName);
            });
            vi.mocked(client.cachedRtcTransports.wait).mockRejectedValue(
                new MatrixError({ errcode: "M_UNRECOGNIZED", error: "Not found" }, 404),
            );

            await expect(driver.getRtcTransports()).rejects.toThrow();

            expect(client.waitForClientWellKnown).not.toHaveBeenCalled();
            expect(client.getClientWellKnown).not.toHaveBeenCalled();
        });

        it("Should not fallback to well-known if config disallows and homerserver advertise no transports", async () => {
            const sdkConfigGet = SdkConfig.get;
            vi.spyOn(SdkConfig, "get").mockImplementation((key?: any, altCaseName?: string): any => {
                if (key === "enable_client_well_known_lookups") return false;
                return sdkConfigGet(key, altCaseName);
            });
            vi.mocked(client.cachedRtcTransports.wait).mockResolvedValue([]);

            await expect(driver.getRtcTransports()).resolves.toEqual({ rtc_transports: [] });

            expect(client.waitForClientWellKnown).not.toHaveBeenCalled();
            expect(client.getClientWellKnown).not.toHaveBeenCalled();
        });

        it("Should fallback to well-known if config allows", async () => {
            const sdkConfigGet = SdkConfig.get;
            vi.spyOn(SdkConfig, "get").mockImplementation((key?: any, altCaseName?: string): any => {
                if (key === "enable_client_well_known_lookups") return true;
                return sdkConfigGet(key, altCaseName);
            });
            vi.mocked(client.cachedRtcTransports.wait).mockRejectedValue(
                new MatrixError({ errcode: "M_UNRECOGNIZED", error: "Not found" }, 404),
            );

            const transports = [{ type: "livekit", livekit_service_url: "https://livekit-jwt.example.com" }];
            client.waitForClientWellKnown.mockResolvedValue({
                "org.matrix.msc4143.rtc_foci": transports,
            });

            await expect(driver.getRtcTransports()).resolves.toEqual({ rtc_transports: transports });

            expect(client.waitForClientWellKnown).toHaveBeenCalled();
        });
    });

    describe("getRtcLivekitToken", () => {
        let driver: WidgetDriver;
        const request = {
            server_name: "example.org",
            url: "wss://livekit.example.org",
            room_id: "!1:example.org",
            slot_id: "m.call",
            member_id: "member-id",
        };

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("gets a LiveKit token from the homeserver", async () => {
            client.getLivekitToken.mockResolvedValue({ jwt: "the-jwt" });

            await expect(driver.getRtcLivekitToken(request)).resolves.toEqual({ jwt: "the-jwt" });
            expect(client.getLivekitToken).toHaveBeenCalledWith(request);
        });

        it("propagates errors from the homeserver", async () => {
            const error = new MatrixError({ errcode: "M_FORBIDDEN", error: "Not in room" }, 403);
            client.getLivekitToken.mockRejectedValue(error);

            await expect(driver.getRtcLivekitToken(request)).rejects.toBe(error);
        });
    });

    describe("delegateRtcLivekitDelayedLeave", () => {
        let driver: WidgetDriver;
        const request = {
            url: "wss://livekit.example.org",
            room_id: "!1:example.org",
            slot_id: "m.call",
            member_id: "member-id",
            delay_id: "delay-id",
        };

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("delegates the delayed leave event to the homeserver", async () => {
            client.delegateDelayedLeave.mockResolvedValue({});

            await expect(driver.delegateRtcLivekitDelayedLeave(request)).resolves.toEqual({});
            expect(client.delegateDelayedLeave).toHaveBeenCalledWith(request);
        });

        it("propagates errors from the homeserver", async () => {
            const error = new MatrixError({ errcode: "M_UNRECOGNIZED", error: "Unrecognized request" }, 404);
            client.delegateDelayedLeave.mockRejectedValue(error);

            await expect(driver.delegateRtcLivekitDelayedLeave(request)).rejects.toBe(error);
        });
    });

    describe("readEventRelations", () => {
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("reads related events from the current room", async () => {
            vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId").mockReturnValue("!this-room-id");

            client.relations.mockResolvedValue({
                originalEvent: new MatrixEvent(),
                events: [],
            });

            await expect(driver.readEventRelations("$event")).resolves.toEqual({
                chunk: [],
                nextBatch: undefined,
                prevBatch: undefined,
            });

            expect(client.relations).toHaveBeenCalledWith("!this-room-id", "$event", null, null, {});
        });

        it("reads related events from a selected room", async () => {
            client.relations.mockResolvedValue({
                originalEvent: new MatrixEvent(),
                events: [new MatrixEvent(), new MatrixEvent()],
                nextBatch: "next-batch-token",
            });

            await expect(driver.readEventRelations("$event", "!room-id")).resolves.toEqual({
                chunk: [expect.objectContaining({ content: {} }), expect.objectContaining({ content: {} })],
                nextBatch: "next-batch-token",
                prevBatch: undefined,
            });

            expect(client.relations).toHaveBeenCalledWith("!room-id", "$event", null, null, {});
        });

        it("reads related events with custom parameters", async () => {
            client.relations.mockResolvedValue({
                originalEvent: new MatrixEvent(),
                events: [],
            });

            await expect(
                driver.readEventRelations(
                    "$event",
                    "!room-id",
                    "m.reference",
                    "m.room.message",
                    "from-token",
                    "to-token",
                    25,
                    "f",
                ),
            ).resolves.toEqual({
                chunk: [],
                nextBatch: undefined,
                prevBatch: undefined,
            });

            expect(client.relations).toHaveBeenCalledWith("!room-id", "$event", "m.reference", "m.room.message", {
                limit: 25,
                from: "from-token",
                to: "to-token",
                dir: Direction.Forward,
            });
        });
    });

    describe("chat effects", () => {
        let driver: WidgetDriver;
        // let client: MatrixClient;

        beforeEach(() => {
            stubClient();
            driver = mkDefaultDriver();
            vi.spyOn(dis, "dispatch").mockReset();
        });

        it("sends chat effects", async () => {
            await driver.sendEvent(
                EventType.RoomMessage,
                {
                    msgtype: MsgType.Text,
                    body: "🎉",
                },
                null,
            );

            expect(dis.dispatch).toHaveBeenCalled();
        });

        it("does not send chat effects in threads", async () => {
            await driver.sendEvent(
                EventType.RoomMessage,
                {
                    "body": "🎉",
                    "m.relates_to": {
                        rel_type: RelationType.Thread,
                        event_id: "$123",
                    },
                },
                null,
            );

            expect(dis.dispatch).not.toHaveBeenCalled();
        });
    });

    describe("sendDelayedEvent", () => {
        let driver: WidgetDriver;
        const roomId = "!this-room-id";

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("sends delayed message events", async () => {
            client._unstable_sendDelayedEvent.mockResolvedValue({
                delay_id: "id",
            });

            await expect(driver.sendDelayedEvent(2000, EventType.RoomMessage, {})).resolves.toEqual({
                roomId,
                delayId: "id",
            });

            expect(client._unstable_sendDelayedEvent).toHaveBeenCalledWith(
                roomId,
                2000,
                null,
                EventType.RoomMessage,
                {},
            );
        });

        it("sends delayed state events", async () => {
            client._unstable_sendDelayedStateEvent.mockResolvedValue({
                delay_id: "id",
            });

            await expect(driver.sendDelayedEvent(2000, EventType.RoomTopic, {}, "")).resolves.toEqual({
                roomId,
                delayId: "id",
            });

            expect(client._unstable_sendDelayedStateEvent).toHaveBeenCalledWith(
                roomId,
                2000,
                EventType.RoomTopic,
                {},
                "",
            );
        });
    });

    describe("updateDelayedEvent", () => {
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("can cancel scheduled delayed events", async () => {
            client._unstable_cancelScheduledDelayedEvent.mockResolvedValue({});
            await expect(driver.cancelScheduledDelayedEvent("id")).resolves.toBeUndefined();
            expect(client._unstable_cancelScheduledDelayedEvent).toHaveBeenCalledWith("id");
        });

        it("can restart scheduled delayed events", async () => {
            client._unstable_restartScheduledDelayedEvent.mockResolvedValue({});
            await expect(driver.restartScheduledDelayedEvent("id")).resolves.toBeUndefined();
            expect(client._unstable_restartScheduledDelayedEvent).toHaveBeenCalledWith("id");
        });

        it("can send scheduled delayed events", async () => {
            client._unstable_sendScheduledDelayedEvent.mockResolvedValue({});
            await expect(driver.sendScheduledDelayedEvent("id")).resolves.toBeUndefined();
            expect(client._unstable_sendScheduledDelayedEvent).toHaveBeenCalledWith("id");
        });

        it("fails to cancel scheduled delayed events", async () => {
            const errorMessage = "Cannot cancel this delayed event";
            client._unstable_cancelScheduledDelayedEvent.mockRejectedValue(new Error(errorMessage));
            await expect(driver.cancelScheduledDelayedEvent("id")).rejects.toThrow(errorMessage);
        });

        it("fails to restart scheduled delayed events", async () => {
            const errorMessage = "Cannot restart this delayed event";
            client._unstable_restartScheduledDelayedEvent.mockRejectedValue(new Error(errorMessage));
            await expect(driver.restartScheduledDelayedEvent("id")).rejects.toThrow(errorMessage);
        });

        it("fails to send scheduled delayed events", async () => {
            const errorMessage = "Cannot send this delayed event";
            client._unstable_sendScheduledDelayedEvent.mockRejectedValue(new Error(errorMessage));
            await expect(driver.sendScheduledDelayedEvent("id")).rejects.toThrow(errorMessage);
        });
    });

    describe("StickyEvent", () => {
        let driver: WidgetDriver;
        const roomId = "!this-room-id";

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("sends sticky message events", async () => {
            client._unstable_sendStickyEvent.mockResolvedValue({
                event_id: "id",
            });

            await expect(driver.sendStickyEvent(2000, EventType.RoomMessage, {})).resolves.toEqual({
                roomId,
                eventId: "id",
            });

            expect(client._unstable_sendStickyEvent).toHaveBeenCalledWith(
                roomId,
                2000,
                null,
                EventType.RoomMessage,
                {},
            );
        });

        it("Reads sticky message", async () => {
            const mockStickyEvent = new MatrixEvent({
                sender: "@alice:example.org",
                type: EventType.RTCMembership,
                content: {
                    msc4354_sticky_key: "7f433807-26aa-441b-810f-43b3fd6d0955",
                },
            });
            const mockRoom: Partial<Room> = {
                roomId: roomId,
                _unstable_getStickyEvents: vi.fn().mockReturnValue([mockStickyEvent]),
            };
            client.getRoom.mockImplementation((roomId) => {
                if (roomId === mockRoom.roomId) return mockRoom as Room;
                return null;
            });

            {
                const stickyEvents = await driver.readStickyEvents(roomId);

                expect(stickyEvents.length).toBe(1);
                const stickyEvent = stickyEvents[0];
                expect(stickyEvent.type).toEqual(mockStickyEvent.getType());
                expect(stickyEvent.sender).toEqual(mockStickyEvent.getSender());
                expect(stickyEvent.content).toEqual(mockStickyEvent.getContent());
            }

            {
                const stickyEvents = await driver.readStickyEvents("!another-room-id");
                expect(stickyEvents.length).toBe(0);
            }

            expect(mockRoom._unstable_getStickyEvents).toHaveBeenCalled();
        });
    });

    describe("sendDelayedStickyEvent", () => {
        let driver: WidgetDriver;
        const roomId = "!this-room-id";

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("sends delayed sticky message events", async () => {
            client._unstable_sendStickyDelayedEvent.mockResolvedValue({
                delay_id: "id",
            });

            await expect(driver.sendDelayedStickyEvent(1000, 2000, EventType.RoomMessage, {})).resolves.toEqual({
                roomId,
                delayId: "id",
            });

            expect(client._unstable_sendStickyDelayedEvent).toHaveBeenCalledWith(
                roomId,
                2000,
                1000,
                null,
                EventType.RoomMessage,
                {},
            );
        });
    });

    describe("searchUserDirectory", () => {
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("searches for users in the user directory", async () => {
            client.searchUserDirectory.mockResolvedValue({
                limited: false,
                results: [{ user_id: "@user", display_name: "Name", avatar_url: "mxc://" }],
            });

            await expect(driver.searchUserDirectory("foo")).resolves.toEqual({
                limited: false,
                results: [{ userId: "@user", displayName: "Name", avatarUrl: "mxc://" }],
            });

            expect(client.searchUserDirectory).toHaveBeenCalledWith({ term: "foo", limit: undefined });
        });

        it("searches for users with a custom limit", async () => {
            client.searchUserDirectory.mockResolvedValue({
                limited: true,
                results: [],
            });

            await expect(driver.searchUserDirectory("foo", 25)).resolves.toEqual({
                limited: true,
                results: [],
            });

            expect(client.searchUserDirectory).toHaveBeenCalledWith({ term: "foo", limit: 25 });
        });
    });

    describe("getMediaConfig", () => {
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("gets the media configuration", async () => {
            client.getMediaConfig.mockResolvedValue({
                "m.upload.size": 1000,
            });

            await expect(driver.getMediaConfig()).resolves.toEqual({
                "m.upload.size": 1000,
            });

            expect(client.getMediaConfig).toHaveBeenCalledWith();
        });
    });

    describe("uploadFile", () => {
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("uploads a file", async () => {
            client.uploadContent.mockResolvedValue({
                content_uri: "mxc://...",
            });

            await expect(driver.uploadFile("data")).resolves.toEqual({
                contentUri: "mxc://...",
            });

            expect(client.uploadContent).toHaveBeenCalledWith("data");
        });
    });

    describe("downloadFile", () => {
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
        });

        it("should download a file and return the blob", async () => {
            // eslint-disable-next-line no-restricted-properties
            client.mxcUrlToHttp.mockImplementation((mxcUrl) => {
                if (mxcUrl === "mxc://example.com/test_file") {
                    return "https://example.com/_matrix/media/v3/download/example.com/test_file";
                }

                return null;
            });

            fetchMock.get("https://example.com/_matrix/media/v3/download/example.com/test_file", "test contents");

            const result = await driver.downloadFile("mxc://example.com/test_file");
            // A type test is impossible here because of
            // https://github.com/jefflau/jest-fetch-mock/issues/209
            // Tell TypeScript that file is a blob.
            const file = result.file as Blob;
            await expect(file.text()).resolves.toEqual("test contents");
        });
    });

    describe("readRoomTimeline", () => {
        const event1 = mkEvent({
            event: true,
            id: "$event-id1",
            type: "org.example.foo",
            user: "@alice:example.org",
            content: { hello: "world" },
            room: "!1:example.org",
        });
        const event2 = mkEvent({
            event: true,
            id: "$event-id2",
            type: "org.example.foo",
            user: "@alice:example.org",
            skey: "",
            content: { hello: "world" },
            room: "!1:example.org",
        });
        let driver: WidgetDriver;

        beforeEach(() => {
            driver = mkDefaultDriver();
            client.getRoom.mockReturnValue({
                getLiveTimeline: () => ({ getEvents: () => [event1, event2] }),
            } as unknown as Room);
        });

        it("reads all events", async () => {
            expect(
                await driver.readRoomTimeline("!1:example.org", "org.example.foo", undefined, undefined, 10, undefined),
            ).toEqual([event2, event1].map((e) => e.getEffectiveEvent()));
        });

        it("reads state events", async () => {
            expect(
                await driver.readRoomTimeline("!1:example.org", "org.example.foo", undefined, "", 10, undefined),
            ).toEqual([event2.getEffectiveEvent()]);
        });

        it("reads up to a limit", async () => {
            expect(
                await driver.readRoomTimeline("!1:example.org", "org.example.foo", undefined, undefined, 1, undefined),
            ).toEqual([event2.getEffectiveEvent()]);
        });

        it("reads up to a specific event", async () => {
            expect(
                await driver.readRoomTimeline(
                    "!1:example.org",
                    "org.example.foo",
                    undefined,
                    undefined,
                    10,
                    event1.getId(),
                ),
            ).toEqual([event2.getEffectiveEvent()]);
        });
    });

    describe("readRoomState", () => {
        const event1 = mkEvent({
            event: true,
            id: "$event-id1",
            type: "org.example.foo",
            user: "@alice:example.org",
            content: { hello: "world" },
            skey: "1",
            room: "!1:example.org",
        });
        const event2 = mkEvent({
            event: true,
            id: "$event-id2",
            type: "org.example.foo",
            user: "@alice:example.org",
            content: { hello: "world" },
            skey: "2",
            room: "!1:example.org",
        });
        let driver: WidgetDriver;
        let getStateEvents: Mock;

        beforeEach(() => {
            driver = mkDefaultDriver();
            getStateEvents = vi.fn();
            client.getRoom.mockReturnValue({
                getLiveTimeline: () => ({ getState: () => ({ getStateEvents }) }),
            } as unknown as Room);
        });

        it("reads a specific state key", async () => {
            getStateEvents.mockImplementation((eventType, stateKey) => {
                if (eventType === "org.example.foo" && stateKey === "1") return event1;
                return undefined;
            });
            expect(await driver.readRoomState("!1:example.org", "org.example.foo", "1")).toEqual([
                event1.getEffectiveEvent(),
            ]);
        });

        it("reads all state keys", async () => {
            getStateEvents.mockImplementation((eventType, stateKey) => {
                if (eventType === "org.example.foo" && stateKey === undefined) return [event1, event2];
                return [];
            });
            expect(await driver.readRoomState("!1:example.org", "org.example.foo", undefined)).toEqual(
                [event1, event2].map((e) => e.getEffectiveEvent()),
            );
        });
    });
});
