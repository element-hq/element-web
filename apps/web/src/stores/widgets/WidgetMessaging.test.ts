/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import {
    vi,
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
    type Mock,
    type MockedFunction,
    type MockedObject,
} from "vitest";
import { findLast, last } from "lodash";
import {
    MatrixEvent,
    type MatrixClient,
    ClientEvent,
    type EventTimeline,
    EventType,
    MatrixEventEvent,
    RoomStateEvent,
    type RoomState,
    type Room,
    type Thread,
} from "matrix-js-sdk/src/matrix";
import {
    ClientWidgetApi,
    type IModalWidgetOpenRequest,
    type IStickerActionRequest,
    type IStickyActionRequest,
    type IWidgetApiRequest,
    MatrixCapabilities,
    WidgetApiDirection,
    WidgetApiFromWidgetAction,
} from "matrix-widget-api";
import type * as MatrixWidgetApi from "matrix-widget-api";
import { waitFor } from "test-utils-rtl";
import { stubClient, mkRoom, mkEvent } from "test-utils";

import { MatrixClientPeg } from "../../MatrixClientPeg";
import { ElementWidget, WidgetMessaging } from "./WidgetMessaging";
import { WidgetPermissionStore } from "./WidgetPermissionStore";
import ActiveWidgetStore from "../ActiveWidgetStore";
import SettingsStore from "../../settings/SettingsStore";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import { UPDATE_EVENT } from "../AsyncStore";
import { type IApp } from "../../utils/WidgetUtils-types";
import { ModalWidgetStore } from "../ModalWidgetStore";
import { ElementWidgetActions, type IViewRoomApiRequest } from "./ElementWidgetActions";
import { ElementWidgetCapabilities } from "./ElementWidgetCapabilities";
import { WidgetType } from "../../widgets/WidgetType";
import { IntegrationManagers } from "../../integrations/IntegrationManagers";
import { type IntegrationManagerInstance } from "../../integrations/IntegrationManagerInstance";

vi.mock("matrix-widget-api", async () => {
    const actual = await vi.importActual<typeof MatrixWidgetApi>("matrix-widget-api");
    return {
        ...actual,
        ClientWidgetApi: vi.fn(function () {
            return {
                on: vi.fn(),
                once: vi.fn(),
                feedEvent: vi.fn(),
                feedToDevice: vi.fn(),
                feedStateUpdate: vi.fn(),
                setViewedRoomId: vi.fn(),
                hasCapability: vi.fn(),
                updateTheme: vi.fn(),
                stop: vi.fn(),
                removeAllListeners: vi.fn(),
            };
        }),
    };
});

vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
}));

const originGetValue = SettingsStore.getValue;

describe("WidgetMessaging", () => {
    let client: MockedObject<MatrixClient>;
    let widget: WidgetMessaging;
    let messaging: MockedObject<ClientWidgetApi>;

    beforeEach(() => {
        stubClient();
        client = vi.mocked(MatrixClientPeg.safeGet());

        const app: IApp = {
            id: "test",
            creatorUserId: "@alice:example.org",
            type: "example",
            url: "https://example.org?user-id=$matrix_user_id&device-id=$org.matrix.msc3819.matrix_device_id&base-url=$org.matrix.msc4039.matrix_base_url&theme=$org.matrix.msc2873.client_theme",
            roomId: "!1:example.org",
        };
        widget = new WidgetMessaging(new ElementWidget(app), {
            app,
            room: mkRoom(client, "!1:example.org"),
            userId: "@alice:example.org",
            creatorUserId: "@alice:example.org",
            waitForIframeLoad: true,
            userWidget: false,
        });
        // Start messaging without an iframe, since ClientWidgetApi is mocked
        widget.start(null as unknown as HTMLIFrameElement);
        messaging = vi.mocked(last(vi.mocked(ClientWidgetApi).mock.instances)!);
        messaging.feedStateUpdate.mockResolvedValue();
    });

    afterEach(() => {
        widget.stop();
    });

    it("should only treat a call widget without an event ID as made by this client when it was", () => {
        const startCallWidget = (madeByClient: boolean): Set<string> => {
            const app: IApp = {
                id: `call-${madeByClient}`,
                creatorUserId: "@alice:example.org",
                type: WidgetType.CALL.preferred,
                url: "https://call.example.org",
                roomId: "!1:example.org",
            };
            if (madeByClient) WidgetPermissionStore.trustDefinition(app);
            const callMessaging = new WidgetMessaging(new ElementWidget(app), {
                app,
                room: mkRoom(client, "!1:example.org"),
                userId: "@alice:example.org",
                creatorUserId: "@alice:example.org",
                waitForIframeLoad: true,
                userWidget: false,
            });
            callMessaging.start(null as unknown as HTMLIFrameElement);
            const driver = last(vi.mocked(ClientWidgetApi).mock.calls)![2];
            callMessaging.stop();
            // @ts-expect-error private field, read to tell which capabilities were given without asking
            return driver.allowedCapabilities;
        };

        const timeline = "org.matrix.msc2762.timeline:!1:example.org";
        expect(startCallWidget(true).has(timeline)).toBe(true);
        // A widget from the room whose event ID the homeserver left out gets nothing without asking
        expect(startCallWidget(false).has(timeline)).toBe(false);
    });

    it("should replace parameters in widget url template", () => {
        const spy = vi.spyOn(SettingsStore, "getValue").mockImplementation((setting) => {
            if (setting === "theme") return "my-theme-for-testing";
            return originGetValue(setting);
        });
        expect(widget.embedUrl).toBe(
            "https://example.org/?user-id=%40userId%3Amatrix.org&device-id=ABCDEFGHI&base-url=https%3A%2F%2Fmatrix-client.matrix.org&theme=my-theme-for-testing&widgetId=test&parentUrl=http%3A%2F%2Flocalhost%2F",
        );
        spy.mockClear();
    });

    it("should replace parameters in widget url template for popout", () => {
        const spy = vi.spyOn(SettingsStore, "getValue").mockImplementation((setting) => {
            if (setting === "theme") return "my-theme-for-testing";
            return originGetValue(setting);
        });
        expect(widget.popoutUrl).toBe(
            "https://example.org/?user-id=%40userId%3Amatrix.org&device-id=ABCDEFGHI&base-url=https%3A%2F%2Fmatrix-client.matrix.org&theme=my-theme-for-testing",
        );
        spy.mockClear();
    });

    it("feeds incoming to-device messages to the widget", async () => {
        const receivedToDevice = {
            message: {
                type: "org.example.foo",
                sender: "@alice:example.org",
                content: {
                    hello: "world",
                },
            },
            encryptionInfo: null,
        };

        client.emit(ClientEvent.ReceivedToDeviceMessage, receivedToDevice);
        await Promise.resolve(); // flush promises
        expect(messaging.feedToDevice).toHaveBeenCalledWith(receivedToDevice.message, false);
    });

    it("feeds incoming encrypted to-device messages to the widget", async () => {
        const receivedToDevice = {
            message: {
                type: "org.example.foo",
                sender: "@alice:example.org",
                content: {
                    hello: "world",
                },
            },
            encryptionInfo: {
                senderVerified: false,
                sender: "@alice:example.org",
                senderCurve25519KeyBase64: "",
                senderDevice: "ABCDEFGHI",
            },
        };

        client.emit(ClientEvent.ReceivedToDeviceMessage, receivedToDevice);
        await Promise.resolve(); // flush promises
        expect(messaging.feedToDevice).toHaveBeenCalledWith(receivedToDevice.message, true);
    });

    it("feeds incoming state updates to the widget", () => {
        const event = mkEvent({
            event: true,
            type: "org.example.foo",
            skey: "",
            user: "@alice:example.org",
            content: { hello: "world" },
            room: "!1:example.org",
        });

        client.emit(RoomStateEvent.Events, event, {} as unknown as RoomState, null);
        expect(messaging.feedStateUpdate).toHaveBeenCalledWith(event.getEffectiveEvent());
    });

    it("informs widget of theme changes", () => {
        let theme = "light";
        const settingsSpy = vi
            .spyOn(SettingsStore, "getValue")
            .mockImplementation((name) => (name === "theme" ? theme : null));
        try {
            // Indicate that the widget is ready
            findLast(messaging.once.mock.calls, ([eventName]) => eventName === "ready")![1]();

            // Now change the theme
            theme = "dark";
            defaultDispatcher.dispatch({ action: Action.RecheckTheme }, true);
            expect(messaging.updateTheme).toHaveBeenLastCalledWith({ name: "dark" });
        } finally {
            settingsSpy.mockRestore();
        }
    });

    describe("feed event", () => {
        let event1: MatrixEvent;
        let event2: MatrixEvent;

        beforeEach(() => {
            event1 = mkEvent({
                event: true,
                id: "$event-id1",
                type: "org.example.foo",
                user: "@alice:example.org",
                content: { hello: "world" },
                room: "!1:example.org",
            });

            event2 = mkEvent({
                event: true,
                id: "$event-id2",
                type: "org.example.foo",
                user: "@alice:example.org",
                content: { hello: "world" },
                room: "!1:example.org",
            });

            const room = mkRoom(client, "!1:example.org");
            client.getRoom.mockImplementation((roomId) => (roomId === "!1:example.org" ? room : null));
            room.getLiveTimeline.mockReturnValue({
                getEvents: (): MatrixEvent[] => [event1, event2],
            } as unknown as EventTimeline);

            messaging.feedEvent.mockResolvedValue();
        });

        it("feeds incoming event to the widget", async () => {
            client.emit(ClientEvent.Event, event1);
            expect(messaging.feedEvent).toHaveBeenCalledWith(event1.getEffectiveEvent());

            client.emit(ClientEvent.Event, event2);
            expect(messaging.feedEvent).toHaveBeenCalledTimes(2);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(event2.getEffectiveEvent());
        });

        it("should not feed incoming event to the widget if seen already", async () => {
            client.emit(ClientEvent.Event, event1);
            expect(messaging.feedEvent).toHaveBeenCalledWith(event1.getEffectiveEvent());

            client.emit(ClientEvent.Event, event2);
            expect(messaging.feedEvent).toHaveBeenCalledTimes(2);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(event2.getEffectiveEvent());

            client.emit(ClientEvent.Event, event1);
            expect(messaging.feedEvent).toHaveBeenCalledTimes(2);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(event2.getEffectiveEvent());
        });

        it("feeds decrypted events asynchronously", async () => {
            const event1Encrypted = new MatrixEvent({
                event_id: event1.getId(),
                type: EventType.RoomMessageEncrypted,
                sender: event1.sender?.userId,
                room_id: event1.getRoomId(),
                content: {},
            });
            const decryptingSpy1 = vi.spyOn(event1Encrypted, "isBeingDecrypted").mockReturnValue(true);
            client.emit(ClientEvent.Event, event1Encrypted);
            const event2Encrypted = new MatrixEvent({
                event_id: event2.getId(),
                type: EventType.RoomMessageEncrypted,
                sender: event2.sender?.userId,
                room_id: event2.getRoomId(),
                content: {},
            });
            const decryptingSpy2 = vi.spyOn(event2Encrypted, "isBeingDecrypted").mockReturnValue(true);
            client.emit(ClientEvent.Event, event2Encrypted);
            expect(messaging.feedEvent).not.toHaveBeenCalled();

            // "Decrypt" the events, but in reverse order; first event 2…
            event2Encrypted.event.type = event2.getType();
            event2Encrypted.event.content = event2.getContent();
            decryptingSpy2.mockReturnValue(false);
            client.emit(MatrixEventEvent.Decrypted, event2Encrypted);
            expect(messaging.feedEvent).toHaveBeenCalledTimes(1);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(event2Encrypted.getEffectiveEvent());
            // …then event 1
            event1Encrypted.event.type = event1.getType();
            event1Encrypted.event.content = event1.getContent();
            decryptingSpy1.mockReturnValue(false);
            client.emit(MatrixEventEvent.Decrypted, event1Encrypted);
            // The events should be fed in that same order so that event 2
            // doesn't have to be blocked on the decryption of event 1 (or
            // worse, dropped)
            expect(messaging.feedEvent).toHaveBeenCalledTimes(2);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(event1Encrypted.getEffectiveEvent());
        });

        it("should not feed incoming event if not in timeline", () => {
            const event = mkEvent({
                event: true,
                id: "$event-id",
                type: "org.example.foo",
                user: "@alice:example.org",
                content: {
                    hello: "world",
                },
                room: "!1:example.org",
            });

            client.emit(ClientEvent.Event, event);
            expect(messaging.feedEvent).toHaveBeenCalledWith(event.getEffectiveEvent());
        });

        it("feeds thread replies to the widget", () => {
            const reply = mkEvent({
                event: true,
                id: "$event-idReply",
                type: "m.room.message",
                user: "@alice:example.org",
                content: {
                    "body": "in the thread",
                    "m.relates_to": { event_id: "$event-id1", rel_type: "m.thread" },
                },
                room: "!1:example.org",
            });
            const room = client.getRoom("!1:example.org")!;
            vi.mocked(room.findEventById).mockImplementation((id) => (id === "$event-id1" ? event1 : undefined));
            room.getThread = vi.fn((id: string) =>
                id === "$event-id1"
                    ? ({ id, liveTimeline: { getEvents: (): MatrixEvent[] => [reply] } } as unknown as Thread)
                    : null,
            );

            // The room's timeline has moved on past the root, but the reply is in the thread's timeline
            client.emit(ClientEvent.Event, event2);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(event2.getEffectiveEvent());
            client.emit(ClientEvent.Event, reply);
            expect(messaging.feedEvent).toHaveBeenCalledTimes(2);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(reply.getEffectiveEvent());

            // ...and only once
            client.emit(ClientEvent.Event, reply);
            expect(messaging.feedEvent).toHaveBeenCalledTimes(2);
        });

        it("feeds incoming event that is not in timeline but relates to unknown parent to the widget", async () => {
            const event = mkEvent({
                event: true,
                id: "$event-idRelation",
                type: "org.example.foo",
                user: "@alice:example.org",
                content: {
                    "hello": "world",
                    "m.relates_to": {
                        event_id: "$unknown-parent",
                        rel_type: "m.reference",
                    },
                },
                room: "!1:example.org",
            });

            client.emit(ClientEvent.Event, event1);
            expect(messaging.feedEvent).toHaveBeenCalledWith(event1.getEffectiveEvent());

            client.emit(ClientEvent.Event, event);
            expect(messaging.feedEvent).toHaveBeenCalledTimes(2);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(event.getEffectiveEvent());

            client.emit(ClientEvent.Event, event1);
            expect(messaging.feedEvent).toHaveBeenCalledTimes(2);
            expect(messaging.feedEvent).toHaveBeenLastCalledWith(event.getEffectiveEvent());
        });
    });
});

describe.each([
    { kind: "room widget", inRoom: true },
    // Persistence of an account widget is keyed by no room
    { kind: "account widget", inRoom: false },
])("WidgetMessaging for a persistent $kind", ({ inRoom }) => {
    const app: IApp = {
        id: "persistent",
        creatorUserId: "@alice:example.org",
        type: "example",
        url: "https://example.org",
        roomId: "!1:example.org",
    };
    const persistenceRoomId = inRoom ? app.roomId : null;
    let widget: WidgetMessaging;
    let iframe: HTMLIFrameElement;

    beforeEach(() => {
        stubClient();
        const client = MatrixClientPeg.safeGet();
        widget = new WidgetMessaging(new ElementWidget(app), {
            app,
            room: inRoom ? mkRoom(client, app.roomId) : undefined,
            userId: "@alice:example.org",
            creatorUserId: "@alice:example.org",
            waitForIframeLoad: true,
            userWidget: false,
        });
        iframe = document.createElement("iframe");
        document.body.appendChild(iframe);
        widget.start(iframe);
        ActiveWidgetStore.instance.setWidgetPersistence(app.id, persistenceRoomId, true);
    });

    afterEach(() => {
        ActiveWidgetStore.instance.setWidgetPersistence(app.id, persistenceRoomId, false);
        widget.stop();
        iframe.remove();
    });

    it("keeps running when stopped while its iframe is in the document", () => {
        widget.stop();
        expect(widget.widgetApi).not.toBeNull();
    });

    it("stops once its iframe has been removed from the document", () => {
        const widgetApi = widget.widgetApi!;
        iframe.remove();
        widget.stop();
        expect(widget.widgetApi).toBeNull();
        expect(widgetApi.stop).toHaveBeenCalled();
    });
});

describe("WidgetMessaging with stickyPromise", () => {
    let client: MockedObject<MatrixClient>;
    let widget: WidgetMessaging;
    let messaging: MockedObject<ClientWidgetApi>;

    beforeEach(() => {
        stubClient();
        client = vi.mocked(MatrixClientPeg.safeGet());
    });

    afterEach(() => {
        widget.stop();
    });
    it("should wait for the sticky promise to resolve before starting messaging", async () => {
        vi.useFakeTimers();
        const getStickyPromise = async () => {
            return new Promise<void>((resolve) => {
                setTimeout(() => {
                    resolve();
                }, 1000);
            });
        };
        const app: IApp = {
            id: "test",
            creatorUserId: "@alice:example.org",
            type: "example",
            url: "https://example.org?user-id=$matrix_user_id&device-id=$org.matrix.msc3819.matrix_device_id&base-url=$org.matrix.msc4039.matrix_base_url",
            roomId: "!1:example.org",
        };
        widget = new WidgetMessaging(new ElementWidget(app), {
            app,
            room: mkRoom(client, "!1:example.org"),
            userId: "@alice:example.org",
            creatorUserId: "@alice:example.org",
            waitForIframeLoad: true,
            userWidget: false,
            stickyPromise: getStickyPromise,
        });

        const setPersistenceSpy = vi.spyOn(ActiveWidgetStore.instance, "setWidgetPersistence");

        // Start messaging without an iframe, since ClientWidgetApi is mocked
        widget.start(null as unknown as HTMLIFrameElement);
        const emitSticky = async () => {
            messaging = vi.mocked(last(vi.mocked(ClientWidgetApi).mock.instances)!);
            messaging?.hasCapability.mockReturnValue(true);
            // messaging.transport.reply will be called but transport is undefined in this test environment
            // This just makes sure the call doesn't throw
            Object.defineProperty(messaging, "transport", { value: { reply: () => {} } });
            messaging.on.mock.calls.find(([event, listener]) => {
                if (event === `action:${WidgetApiFromWidgetAction.UpdateAlwaysOnScreen}`) {
                    listener({ preventDefault: () => {}, detail: { data: { value: true } } });
                    return true;
                }
            });
        };
        await emitSticky();
        expect(setPersistenceSpy).not.toHaveBeenCalled();
        // Advance the fake timer so that the sticky promise resolves
        vi.runAllTimers();
        // Use a real timer and wait for the next tick so the sticky promise can resolve
        vi.useRealTimers();

        await waitFor(() => expect(setPersistenceSpy).toHaveBeenCalled(), { interval: 5 });
    });
});

describe("WidgetMessaging as an account widget", () => {
    let widget: WidgetMessaging;
    let messaging: MockedObject<ClientWidgetApi>;
    let getRoomId: MockedFunction<() => string | null>;

    beforeEach(() => {
        stubClient();
        // I give up, getting the return type of spyOn right is hopeless
        getRoomId = vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId") as unknown as MockedFunction<
            () => string | null
        >;
        getRoomId.mockReturnValue("!1:example.org");

        const app: IApp = {
            id: "test",
            creatorUserId: "@alice:example.org",
            type: "example",
            url: "https://example.org?user-id=$matrix_user_id&device-id=$org.matrix.msc3819.matrix_device_id&base-url=$org.matrix.msc4039.matrix_base_url&theme=$org.matrix.msc2873.client_theme",
            roomId: "!1:example.org",
        };
        widget = new WidgetMessaging(new ElementWidget(app), {
            app,
            userId: "@alice:example.org",
            creatorUserId: "@alice:example.org",
            waitForIframeLoad: true,
            userWidget: false,
        });
        // Start messaging without an iframe, since ClientWidgetApi is mocked
        widget.start(null as unknown as HTMLIFrameElement);
        messaging = vi.mocked(last(vi.mocked(ClientWidgetApi).mock.instances)!);
    });

    afterEach(() => {
        widget.stop();
        getRoomId.mockRestore();
    });

    it("updates viewed room", () => {
        expect(messaging.setViewedRoomId).toHaveBeenCalledTimes(1);
        expect(messaging.setViewedRoomId).toHaveBeenLastCalledWith("!1:example.org");
        getRoomId.mockReturnValue("!2:example.org");
        SDKContextClass.instance.roomViewStore.emit(UPDATE_EVENT);
        expect(messaging.setViewedRoomId).toHaveBeenCalledTimes(2);
        expect(messaging.setViewedRoomId).toHaveBeenLastCalledWith("!2:example.org");
    });
});

function createTransportEvent<T extends IWidgetApiRequest>(data: T["data"]): CustomEvent<T> {
    // Not the complete CustomEvent but good nuff.
    return {
        preventDefault: () => {},
        detail: {
            action: WidgetApiFromWidgetAction.OpenModalWidget,
            data: data,
            api: WidgetApiDirection.FromWidget,
            requestId: "12345",
            widgetId: "test",
        },
    } as unknown as CustomEvent;
}

describe("WidgetMessaging action handling", () => {
    let widget: WidgetMessaging;
    let messaging: MockedObject<ClientWidgetApi>;
    let actionFns: Record<string, (ev: any) => void>;

    beforeEach(() => {
        const client = stubClient();

        const app: IApp = {
            id: "test",
            creatorUserId: "@alice:example.org",
            type: "example",
            url: "https://example.org?user-id=$matrix_user_id&device-id=$org.matrix.msc3819.matrix_device_id&base-url=$org.matrix.msc4039.matrix_base_url&theme=$org.matrix.msc2873.client_theme",
            roomId: "!1:example.org",
        };
        widget = new WidgetMessaging(new ElementWidget(app), {
            app,
            room: mkRoom(client, "!1:example.org"),
            userId: "@alice:example.org",
            creatorUserId: "@alice:example.org",
            waitForIframeLoad: true,
            userWidget: false,
        });
        // Start messaging without an iframe, since ClientWidgetApi is mocked
        widget.start(null as unknown as HTMLIFrameElement);
        messaging = vi.mocked(last(vi.mocked(ClientWidgetApi).mock.instances)!);
        Object.defineProperty(messaging, "transport", { value: { reply: vi.fn() } });
        actionFns = Object.fromEntries(messaging.on.mock.calls as any);
    });

    afterEach(() => {
        widget.stop();
        vi.resetAllMocks();
    });

    describe("open modal widget", () => {
        beforeEach(() => {
            // Trivial mock of ModalWidgetStore
            let hasModal = false;
            vi.spyOn(ModalWidgetStore.instance, "openModalWidget").mockImplementation(() => {
                if (hasModal) {
                    throw Error("Modal already in view");
                }
                hasModal = true;
            });
            vi.spyOn(ModalWidgetStore.instance, "canOpenModalWidget").mockImplementation(() => !hasModal);
            vi.spyOn(ModalWidgetStore.instance, "closeModalWidget").mockImplementation(() => {
                if (!hasModal) {
                    throw Error("No modal in view");
                }
                hasModal = false;
            });
        });

        it("handles an open modal request", () => {
            const ev = createTransportEvent<IModalWidgetOpenRequest>({ type: "foo", url: "https://modal.example/" });
            actionFns[`action:${WidgetApiFromWidgetAction.OpenModalWidget}`](ev);
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {});
        });

        it("responds with an error if a modal is already open", () => {
            const ev = createTransportEvent<IModalWidgetOpenRequest>({ type: "foo", url: "https://modal.example/" });
            actionFns[`action:${WidgetApiFromWidgetAction.OpenModalWidget}`](ev);
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {});
            vi.mocked(messaging.transport.reply).mockReset();
            actionFns[`action:${WidgetApiFromWidgetAction.OpenModalWidget}`](ev);
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {
                error: { message: "Unable to open modal at this time" },
            });
        });
    });

    describe("view room", () => {
        afterEach(() => {
            vi.resetAllMocks();
        });
        it("errors on invalid room", () => {
            const ev = createTransportEvent<IViewRoomApiRequest>({ room_id: null } as any);
            actionFns[`action:${ElementWidgetActions.ViewRoom}`](ev);
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {
                error: { message: "Room ID not supplied." },
            });
        });
        it("errors on missing permissions", () => {
            const ev = createTransportEvent<IViewRoomApiRequest>({ room_id: "!foo:example.org" } as any);
            actionFns[`action:${ElementWidgetActions.ViewRoom}`](ev);
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {
                error: { message: "This widget does not have permission for this action (denied)." },
            });
        });
        it("handles room change", async () => {
            const ev = createTransportEvent<IViewRoomApiRequest>({ room_id: "!foo:example.org" } as any);
            messaging.hasCapability.mockImplementation(
                (capability) => capability === ElementWidgetCapabilities.CanChangeViewedRoom,
            );
            const dispatch = (defaultDispatcher.dispatch = vi.fn());
            actionFns[`action:${ElementWidgetActions.ViewRoom}`](ev);
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {});
            expect(dispatch).toHaveBeenCalledWith({
                action: "view_room",
                metricsTrigger: "Widget",
                room_id: "!foo:example.org",
            });
        });
    });

    describe("always on screen", () => {
        let setWidgetPersistence: Mock<ActiveWidgetStore["setWidgetPersistence"]>;
        beforeEach(() => {
            setWidgetPersistence = vi.spyOn(ActiveWidgetStore.instance, "setWidgetPersistence");
        });

        it("does nothing if the widget does not have permission", () => {
            const ev = createTransportEvent<IStickyActionRequest>({ value: true });
            actionFns[`action:${WidgetApiFromWidgetAction.UpdateAlwaysOnScreen}`](ev);
            // Currently there is no error response for this.
            expect(messaging.transport.reply).not.toHaveBeenCalled();
        });

        it("handles setting a widget as sticky", () => {
            messaging.hasCapability.mockImplementation(
                (capability) => capability === MatrixCapabilities.AlwaysOnScreen,
            );
            const ev = createTransportEvent<IStickyActionRequest>({ value: true });
            actionFns[`action:${WidgetApiFromWidgetAction.UpdateAlwaysOnScreen}`](ev);
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {});
            expect(setWidgetPersistence).toHaveBeenCalledTimes(1);
        });

        it("handles setting a widget as unsticky", () => {
            messaging.hasCapability.mockImplementation(
                (capability) => capability === MatrixCapabilities.AlwaysOnScreen,
            );
            const evOpen = createTransportEvent<IStickyActionRequest>({ value: true });
            actionFns[`action:${WidgetApiFromWidgetAction.UpdateAlwaysOnScreen}`](evOpen);
            expect(messaging.transport.reply).toHaveBeenCalledWith(evOpen.detail, {});
            expect(setWidgetPersistence).toHaveBeenCalledTimes(1);
            vi.mocked(messaging.transport.reply).mockReset();
            const evClose = createTransportEvent<IStickyActionRequest>({ value: false });
            actionFns[`action:${WidgetApiFromWidgetAction.UpdateAlwaysOnScreen}`](evClose);
            expect(messaging.transport.reply).toHaveBeenCalledWith(evClose.detail, {});
            expect(setWidgetPersistence).toHaveBeenCalledTimes(2);
        });
    });

    describe("send sticker", () => {
        it("does nothing if the widget does not have permission", () => {
            const ev = createTransportEvent<IStickerActionRequest>({ name: "foo", content: { url: "bar" } });
            actionFns[`action:${WidgetApiFromWidgetAction.SendSticker}`](ev);
            // Currently there is no error response for this.
            expect(messaging.transport.reply).not.toHaveBeenCalled();
        });

        it("handles setting a widget as sticky", () => {
            messaging.hasCapability.mockImplementation(
                (capability) => capability === MatrixCapabilities.StickerSending,
            );
            const ev = createTransportEvent<IStickerActionRequest>({ name: "foo", content: { url: "bar" } });
            const dispatch = (defaultDispatcher.dispatch = vi.fn());
            actionFns[`action:${WidgetApiFromWidgetAction.SendSticker}`](ev);
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {});
            expect(dispatch).toHaveBeenCalledWith({
                action: "m.sticker",
                data: { content: { url: "bar" }, name: "foo" },
                widgetId: "test",
            });
        });
    });
});

describe("WidgetMessaging action handling for stickerpicker", () => {
    let widget: WidgetMessaging;
    let messaging: MockedObject<ClientWidgetApi>;
    let actionFns: Record<string, (ev: any) => void>;
    let room: Room;

    beforeEach(() => {
        const client = vi.mocked(stubClient());
        room = mkRoom(client, "!1:example.org");
        client.getRoom.mockImplementation((roomId) => (roomId === room.roomId ? room : null));
        const getRoomId = vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId") as unknown as MockedFunction<
            () => string | null
        >;
        getRoomId.mockReturnValue(room.roomId);
        const app: IApp = {
            id: "test",
            creatorUserId: "@alice:example.org",
            type: WidgetType.STICKERPICKER.preferred,
            url: "https://example.org?user-id=$matrix_user_id&device-id=$org.matrix.msc3819.matrix_device_id&base-url=$org.matrix.msc4039.matrix_base_url&theme=$org.matrix.msc2873.client_theme",
            roomId: room.roomId,
        };
        widget = new WidgetMessaging(new ElementWidget(app), {
            app,
            room,
            userId: "@alice:example.org",
            creatorUserId: "@alice:example.org",
            waitForIframeLoad: true,
            userWidget: false,
        });
        // Start messaging without an iframe, since ClientWidgetApi is mocked
        widget.start(null as unknown as HTMLIFrameElement);
        messaging = vi.mocked(last(vi.mocked(ClientWidgetApi).mock.instances)!);
        Object.defineProperty(messaging, "transport", { value: { reply: vi.fn() } });
        actionFns = Object.fromEntries(messaging.on.mock.calls as any);
    });

    afterEach(() => {
        widget.stop();
        vi.resetAllMocks();
    });

    describe("open integrations manager", () => {
        let openIntegrationManager: Mock<IntegrationManagerInstance["open"]>;
        beforeEach(() => {
            // Trivial mock of ModalWidgetStore
            openIntegrationManager = vi.fn();
            const inst = IntegrationManagers.sharedInstance();
            vi.spyOn(inst, "getPrimaryManager").mockImplementation(
                () =>
                    ({
                        open: openIntegrationManager,
                    }) as any,
            );
        });

        it("open the integration manager", () => {
            const ev = createTransportEvent<IWidgetApiRequest>({ integType: "my_integ_type", integId: "my_integ_id" });
            const dispatch = (defaultDispatcher.dispatch = vi.fn());
            actionFns[`action:${ElementWidgetActions.OpenIntegrationManager}`](ev);
            expect(dispatch).toHaveBeenCalledWith({
                action: "stickerpicker_close",
            });
            expect(messaging.transport.reply).toHaveBeenCalledWith(ev.detail, {});
            expect(openIntegrationManager).toHaveBeenCalledWith(room, `type_my_integ_type`, "my_integ_id");
        });
    });
});
