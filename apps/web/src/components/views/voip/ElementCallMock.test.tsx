/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, act, waitFor } from "test-utils-rtl";
import { stubClient } from "test-utils";
import userEvent from "@testing-library/user-event";
import { EventType, TypedEventEmitter, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import {
    type CallMembership,
    MatrixRTCSession,
    MatrixRTCSessionEvent,
    type MatrixRTCSessionEventHandlerMap,
    RTC_CALL_INTENT_VIDEO,
} from "matrix-js-sdk/src/matrixrtc";

import {
    type ElementCallHandle,
    type ElementCallHostBridge,
    type ElementCallProps,
    UserIntent,
    configurationForIntent,
} from "@element-hq/element-call-component/api";
import { ElementCall, initializeElementCall } from "./ElementCallMock";
import { CallStore } from "../../../stores/CallStore";

// The mock builds its own session from the room it is given, as the real component does: give it ours
const rtc = vi.hoisted(() => ({ session: undefined as unknown }));
vi.mock("matrix-js-sdk/src/matrixrtc", async (importOriginal) => ({
    ...(await importOriginal<typeof import("matrix-js-sdk/src/matrixrtc")>()),
    MatrixRTCSession: vi.fn(function () {
        return rtc.session;
    }),
}));

const roomId = "!1:example.org";

const mkMembership = (sender: string, deviceId: string): CallMembership =>
    ({ sender, deviceId, memberId: `${sender}:${deviceId}` }) as CallMembership;

const room = { roomId } as Room;

class MockSession extends TypedEventEmitter<MatrixRTCSessionEvent, MatrixRTCSessionEventHandlerMap> {
    public memberships: CallMembership[] = [];
    public room = room;
    public stop = vi.fn(async () => {});

    public setMemberships(memberships: CallMembership[]): void {
        const prev = this.memberships;
        this.memberships = memberships;
        this.emit(MatrixRTCSessionEvent.MembershipsChanged, prev, memberships);
    }
}

describe("ElementCallMock", () => {
    let client: MatrixClient;
    let session: MockSession;
    let bridge: ElementCallHostBridge;

    beforeEach(() => {
        client = stubClient();
        session = new MockSession();
        rtc.session = session;
        vi.spyOn(client, "getUserId").mockReturnValue("@alice:example.org");
        vi.spyOn(client, "getDeviceId").mockReturnValue("ALICEDEVICE");
        vi.spyOn(client, "sendStateEvent").mockResolvedValue({ event_id: "$event" });

        bridge = {
            setAlwaysOnScreen: vi.fn(async () => {}),
            contentLoaded: vi.fn(async () => {}),
            notifyJoined: vi.fn(async () => {}),
            notifyHungUp: vi.fn(async () => {}),
            notifyDeviceMute: vi.fn(async () => {}),
            close: vi.fn(async () => {}),
        };
    });

    const renderCall = (props: Partial<ElementCallProps> = {}): void => {
        render(<ElementCall client={client} room={room} hostBridge={bridge} {...props} />);
    };

    it("watches a session of its own for the room it is given, not the client's", () => {
        renderCall();
        expect(MatrixRTCSession).toHaveBeenCalledWith(client, room, { application: "m.call", id: "ROOM" });
    });

    it("shows the room and intent, and reports contentLoaded to the host", async () => {
        renderCall({ intent: UserIntent.StartNewCallDM });
        expect(screen.getByText(/!1:example.org · intent start_call_dm/)).toBeInTheDocument();
        await waitFor(() => expect(bridge.contentLoaded).toHaveBeenCalled());
        await waitFor(() =>
            expect(screen.getByRole("list", { name: "HostBridge log" })).toHaveTextContent("→ contentLoaded"),
        );
    });

    it("lists the session members and marks our own device", () => {
        session.memberships = [
            mkMembership("@alice:example.org", "ALICEDEVICE"),
            mkMembership("@bob:example.org", "BOBDEVICE"),
        ];
        renderCall();
        expect(screen.getByText("@alice:example.org (ALICEDEVICE) – you")).toBeInTheDocument();
        expect(screen.getByText("@bob:example.org (BOBDEVICE)")).toBeInTheDocument();
    });

    it("updates when the memberships change", () => {
        renderCall();
        expect(screen.getByText("No one is in this call")).toBeInTheDocument();
        act(() => session.setMemberships([mkMembership("@carol:example.org", "CAROLDEVICE")]));
        expect(screen.getByText("@carol:example.org (CAROLDEVICE)")).toBeInTheDocument();
    });

    it("renders the effective configuration derived from the intent plus overrides", () => {
        renderCall({ intent: UserIntent.JoinExistingCall, config: { skipLobby: true, hideScreensharing: true } });
        const shown = JSON.parse(screen.getByLabelText("Effective configuration").textContent!);
        expect(shown.intent).toBe("join_existing");
        expect(shown.config).toEqual({ skipLobby: true, hideScreensharing: true });
        expect(shown.effective).toEqual({
            ...configurationForIntent(UserIntent.JoinExistingCall),
            skipLobby: true,
            hideScreensharing: true,
        });
        expect(shown.effective.callIntent).toBe(RTC_CALL_INTENT_VIDEO);
    });

    it("shows the theme and language it is given, and follows changes to them", () => {
        const { rerender } = render(<ElementCall client={client} room={room} theme="light" language="en" />);
        expect(screen.getByText(/theme light · language en/)).toBeInTheDocument();
        rerender(<ElementCall client={client} room={room} theme="dark" language="de" />);
        expect(screen.getByText(/theme dark · language de/)).toBeInTheDocument();
    });

    it("records what initializeElementCall was given", async () => {
        await initializeElementCall({ rageshake: { submit_url: "https://rageshake.example.org" } });
        renderCall();
        expect(screen.getByText(/initializeElementCall: .*rageshake\.example\.org/)).toBeInTheDocument();
    });

    it("drives every EC → host bridge method from its buttons", async () => {
        const user = userEvent.setup();
        renderCall();

        await user.click(screen.getByRole("button", { name: "notifyJoined" }));
        expect(bridge.notifyJoined).toHaveBeenCalled();
        expect(screen.getByText(/in call/)).toBeInTheDocument();
        // Joining publishes an RTC membership for this device, as the real component would
        expect(client.sendStateEvent).toHaveBeenCalledWith(
            roomId,
            EventType.GroupCallMemberPrefix,
            expect.objectContaining({ application: "m.call", device_id: "ALICEDEVICE" }),
            "_@alice:example.org_ALICEDEVICE_m.call",
        );

        await user.click(screen.getByRole("button", { name: "notifyHungUp" }));
        expect(bridge.notifyHungUp).toHaveBeenCalled();
        expect(client.sendStateEvent).toHaveBeenLastCalledWith(
            roomId,
            EventType.GroupCallMemberPrefix,
            {},
            "_@alice:example.org_ALICEDEVICE_m.call",
        );

        await user.click(screen.getByRole("button", { name: "setAlwaysOnScreen(true)" }));
        expect(bridge.setAlwaysOnScreen).toHaveBeenCalledWith(true);
        await user.click(screen.getByRole("button", { name: "setAlwaysOnScreen(false)" }));
        expect(bridge.setAlwaysOnScreen).toHaveBeenCalledWith(false);

        await user.click(screen.getByRole("button", { name: "Mute audio" }));
        expect(bridge.notifyDeviceMute).toHaveBeenCalledWith({ audio_enabled: false, video_enabled: true });

        await user.click(screen.getByRole("button", { name: "Close" }));
        expect(bridge.close).toHaveBeenCalled();
    });

    it("publishes the configured LiveKit transports as livekit foci only", async () => {
        vi.spyOn(CallStore.instance, "getConfiguredRTCTransports").mockReturnValue([
            { type: "m.livekit", url: "wss://sfu.example.org" },
            { type: "livekit", livekit_service_url: "https://livekit-jwt.example.org" },
            { type: "something_else" },
        ]);
        const user = userEvent.setup();
        renderCall();

        await user.click(screen.getByRole("button", { name: "notifyJoined" }));
        const [, , membership] = vi.mocked(client.sendStateEvent).mock.lastCall!;
        const foci = (membership as { foci_preferred: { type: string }[] }).foci_preferred;
        // Deployed clients only read `livekit`, and Ruma-based clients fail on any focus type they don't know
        expect(foci.map(({ type }) => type)).not.toContain("m.livekit");
        expect(foci).toContainEqual({
            type: "livekit",
            livekit_service_url: "https://livekit-jwt.example.org",
            livekit_alias: "element-call-mock",
        });
    });

    it("clears its membership when unmounted while in the call", async () => {
        const user = userEvent.setup();
        const { unmount } = render(<ElementCall client={client} room={room} hostBridge={bridge} />);
        await user.click(screen.getByRole("button", { name: "notifyJoined" }));
        vi.mocked(client.sendStateEvent).mockClear();

        unmount();
        expect(session.stop).toHaveBeenCalled();
        expect(client.sendStateEvent).toHaveBeenCalledWith(
            roomId,
            EventType.GroupCallMemberPrefix,
            {},
            "_@alice:example.org_ALICEDEVICE_m.call",
        );
    });

    it("does not touch room state when unmounted while in the lobby", () => {
        const { unmount } = render(<ElementCall client={client} room={room} hostBridge={bridge} />);
        unmount();
        expect(client.sendStateEvent).not.toHaveBeenCalled();
    });

    it("leaves the call and gives up the screen before closing", async () => {
        const user = userEvent.setup();
        const order: string[] = [];
        vi.mocked(bridge.notifyHungUp!).mockImplementation(async () => {
            order.push("notifyHungUp");
        });
        vi.mocked(bridge.setAlwaysOnScreen!).mockImplementation(async (v: boolean) => {
            order.push(`setAlwaysOnScreen(${v})`);
        });
        vi.mocked(bridge.close!).mockImplementation(async () => {
            order.push("close");
        });
        renderCall();

        await user.click(screen.getByRole("button", { name: "notifyJoined" }));
        await user.click(screen.getByRole("button", { name: "setAlwaysOnScreen(true)" }));
        await user.click(screen.getByRole("button", { name: "Close" }));

        expect(order).toEqual(["setAlwaysOnScreen(true)", "notifyHungUp", "setAlwaysOnScreen(false)", "close"]);
        expect(screen.getByText(/in lobby/)).toBeInTheDocument();
    });

    it("shows what the host bridge says about itself", () => {
        renderCall({ hostBridge: { ...bridge, allowJoinUnmutedViaIntent: true } });
        expect(
            screen.getByText(/supportsReactions: true · allowJoinUnmutedViaIntent: true · close: Yes/),
        ).toBeInTheDocument();
        // Defaults, as Element Call reads them
        renderCall({ hostBridge: {} });
        expect(
            screen.getByText(/supportsReactions: true · allowJoinUnmutedViaIntent: false · close: No/),
        ).toBeInTheDocument();
    });

    it("hides the close button when the host does not offer to be closed", () => {
        renderCall({ hostBridge: { ...bridge, close: undefined } });
        expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    });

    it("carries out the host's requests through its handle, and says so", async () => {
        const user = userEvent.setup();
        const handle = React.createRef<ElementCallHandle>();
        render(<ElementCall client={client} room={room} hostBridge={bridge} ref={handle} />);
        const log = screen.getByRole("list", { name: "HostBridge log" });
        expect(handle.current).not.toBeNull();

        let muteState: unknown;
        await act(async () => {
            muteState = await handle.current!.setDeviceMute({ audio_enabled: false });
        });
        expect(muteState).toEqual({ audio_enabled: false, video_enabled: true });
        expect(screen.getByRole("button", { name: "Unmute audio" })).toBeInTheDocument();

        // Nothing to hang up while in the lobby, as with the real component
        await expect(handle.current!.hangUp()).rejects.toThrow("Nothing in Element Call can hang up right now");

        await user.click(screen.getByRole("button", { name: "notifyJoined" }));
        await act(() => handle.current!.hangUp());
        expect(bridge.notifyHungUp).toHaveBeenCalled();
        expect(log).toHaveTextContent("← hangUp");
        expect(screen.getByText(/in lobby/)).toBeInTheDocument();
    });

    it("talks to whichever host bridge it was most recently given", async () => {
        const user = userEvent.setup();
        const { rerender } = render(<ElementCall client={client} room={room} hostBridge={bridge} />);
        const later: ElementCallHostBridge = { notifyJoined: vi.fn(async () => {}) };
        rerender(<ElementCall client={client} room={room} hostBridge={later} />);

        await user.click(screen.getByRole("button", { name: "notifyJoined" }));
        expect(later.notifyJoined).toHaveBeenCalled();
        expect(bridge.notifyJoined).not.toHaveBeenCalled();
    });
});
