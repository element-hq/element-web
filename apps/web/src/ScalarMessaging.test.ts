/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HistoryVisibility, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { WidgetKind } from "matrix-widget-api";
import { mkStubRoom, stubClient } from "test-utils";

import Modal from "./Modal";
import * as ScalarMessaging from "./ScalarMessaging";
import SdkConfig from "./SdkConfig";
import { IntegrationManagerInviteDialog } from "./components/views/dialogs/IntegrationManagerInviteDialog";
import { SDKContextClass } from "./contexts/SDKContextClass";
import { IntegrationManagers } from "./integrations/IntegrationManagers";
import { ElementWidget } from "./stores/widgets/WidgetMessaging";
import WidgetUtils, { type UserWidget } from "./utils/WidgetUtils";

const ORIGIN = "https://integrations.example.org";
const ROOM_ID = "!room:example.org";
const BOT_ID = "@bot:example.org";

/** A stand-in for a frame's window, recording the responses sent to it. */
function makeFrame(): Window & { postMessage: ReturnType<typeof vi.fn> } {
    return { postMessage: vi.fn() } as unknown as Window & { postMessage: ReturnType<typeof vi.fn> };
}

describe("ScalarMessaging", () => {
    let client: MatrixClient;
    let managerWindow: ReturnType<typeof makeFrame>;

    /** Sends a request to the app as a frame would, by default as the integration manager. */
    function send(data: Record<string, unknown>, { source = managerWindow, origin = ORIGIN } = {}): void {
        window.dispatchEvent(new MessageEvent("message", { data, source, origin }));
    }

    /** The response sent to a frame for its last request, or undefined if it got none. */
    function lastResponse(frame = managerWindow): unknown {
        return frame.postMessage.mock.lastCall?.[0]?.response;
    }

    /** Makes the invite dialog answer with the given result. */
    function answerInviteDialog(confirmed: boolean | undefined): void {
        vi.spyOn(Modal, "createDialog").mockReturnValue({
            finished: Promise.resolve([confirmed]),
            close: vi.fn(),
        } as unknown as ReturnType<typeof Modal.createDialog>);
    }

    beforeEach(() => {
        client = stubClient();
        managerWindow = makeFrame();
        ScalarMessaging.startListening({ window: managerWindow, origin: ORIGIN, roomId: ROOM_ID });
    });

    afterEach(() => {
        ScalarMessaging.stopListening(managerWindow);
        vi.restoreAllMocks();
    });

    describe("which requests are handled", () => {
        it("should handle requests from the integration manager's iframe", () => {
            send({ action: "get_membership_count", room_id: ROOM_ID });
            expect(lastResponse()).toBe(1);
        });

        it("should ignore requests from another frame with the integration manager's origin", () => {
            const widgetWindow = makeFrame();
            send({ action: "get_membership_count", room_id: ROOM_ID }, { source: widgetWindow });
            expect(widgetWindow.postMessage).not.toHaveBeenCalled();
        });

        it("should ignore requests from the integration manager's iframe with another origin", () => {
            send({ action: "get_membership_count", room_id: ROOM_ID }, { origin: "https://evil.example.org" });
            expect(managerWindow.postMessage).not.toHaveBeenCalled();
        });

        it("should ignore requests once the integration manager is closed", () => {
            ScalarMessaging.stopListening(managerWindow);
            send({ action: "get_membership_count", room_id: ROOM_ID });
            expect(managerWindow.postMessage).not.toHaveBeenCalled();
        });

        it("should only handle requests from the integration manager opened last", () => {
            const newManagerWindow = makeFrame();
            ScalarMessaging.startListening({ window: newManagerWindow, origin: ORIGIN, roomId: ROOM_ID });
            // Closing the old manager must not stop the new one
            ScalarMessaging.stopListening(managerWindow);

            send({ action: "get_membership_count", room_id: ROOM_ID });
            send({ action: "get_membership_count", room_id: ROOM_ID }, { source: newManagerWindow });
            expect(managerWindow.postMessage).not.toHaveBeenCalled();
            expect(lastResponse(newManagerWindow)).toBe(1);

            ScalarMessaging.stopListening(newManagerWindow);
        });

        it("should refuse requests about a room other than the one the integration manager was opened for", () => {
            send({ action: "get_membership_count", room_id: "!other:example.org" });
            expect(lastResponse()).toEqual({ error: { message: "Room !other:example.org not visible" } });
        });
    });

    describe("invite", () => {
        let room: Room;

        beforeEach(() => {
            // The same room each time it is looked up, by default one whose history an invite does not share
            room = mkStubRoom(ROOM_ID, "Team room", client);
            room.getHistoryVisibility = vi.fn().mockReturnValue(HistoryVisibility.Joined);
            vi.mocked(client.getRoom).mockReturnValue(room);
        });

        it("should invite once the user confirms", async () => {
            answerInviteDialog(true);
            send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });

            await vi.waitFor(() => expect(lastResponse()).toEqual({ success: true }));
            const [component, props] = vi.mocked(Modal.createDialog).mock.calls[0];
            expect(component).toBe(IntegrationManagerInviteDialog);
            expect(props).toEqual(expect.objectContaining({ client, userId: BOT_ID }));
            expect((props as { room: Room }).room.roomId).toBe(ROOM_ID);
            expect(client.invite).toHaveBeenCalledWith(ROOM_ID, BOT_ID);
        });

        it.each([
            ["declines", false],
            ["dismisses the dialog", undefined],
        ])("should not invite when the user %s", async (_, answer) => {
            answerInviteDialog(answer);
            send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });

            await vi.waitFor(() => expect(lastResponse()).toEqual({ error: { message: "The invite was declined." } }));
            expect(client.invite).not.toHaveBeenCalled();
        });

        it("should refuse further invites while one is waiting to be confirmed", async () => {
            let answer!: (confirmed: boolean) => void;
            vi.spyOn(Modal, "createDialog").mockReturnValue({
                finished: new Promise((resolve) => (answer = (confirmed) => resolve([confirmed]))),
                close: vi.fn(),
            } as unknown as ReturnType<typeof Modal.createDialog>);

            send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
            send({ action: "invite", room_id: ROOM_ID, user_id: "@other:example.org" });
            expect(lastResponse()).toEqual({ error: { message: "Another invite is waiting to be confirmed." } });
            expect(Modal.createDialog).toHaveBeenCalledTimes(1);

            answer(true);
            await vi.waitFor(() => expect(lastResponse()).toEqual({ success: true }));
            expect(client.invite).toHaveBeenCalledTimes(1);
            expect(client.invite).toHaveBeenCalledWith(ROOM_ID, BOT_ID);
        });

        it("should ask again once the previous invite was answered", async () => {
            answerInviteDialog(false);
            send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
            await vi.waitFor(() => expect(lastResponse()).toBeDefined());

            send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
            await vi.waitFor(() => expect(Modal.createDialog).toHaveBeenCalledTimes(2));
        });

        it("should not ask when the user is already in the room", () => {
            vi.spyOn(Modal, "createDialog");
            const room = client.getRoom(ROOM_ID)!;
            vi.mocked(room.getMember).mockReturnValue({
                membership: KnownMembership.Join,
            } as unknown as ReturnType<Room["getMember"]>);
            vi.mocked(client.getRoom).mockReturnValue(room);

            send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
            expect(lastResponse()).toEqual({ success: true });
            expect(Modal.createDialog).not.toHaveBeenCalled();
            expect(client.invite).not.toHaveBeenCalled();
        });

        it("should refuse to invite to a room the client does not know", () => {
            vi.spyOn(Modal, "createDialog");
            vi.mocked(client.getRoom).mockReturnValue(null);

            send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
            expect(lastResponse()).toEqual({ error: { message: "This room is not recognised." } });
            expect(Modal.createDialog).not.toHaveBeenCalled();
        });

        it("should report when the invite fails", async () => {
            answerInviteDialog(true);
            vi.mocked(client.invite).mockRejectedValue(new Error("Forbidden"));
            send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });

            await vi.waitFor(() =>
                expect(lastResponse()).toEqual({
                    error: { message: "You need to be able to invite users to do that.", _error: expect.any(Error) },
                }),
            );
        });

        it.each([
            ["an object", { toString: () => BOT_ID }],
            ["a number", 42],
            ["missing the @", "bot:example.org"],
            ["missing the server name", "@bot"],
            ["with an empty localpart", "@:example.org"],
            ["with whitespace", "@bot :example.org"],
            ["with a control character", "@bot\u0000:example.org"],
            ["with a newline", "@bot:example.org\n"],
            ["with a right-to-left override", "@\u202Etob:example.org"],
            ["with a bidirectional isolate", "@bot\u2066:example.org"],
            ["with non-ASCII characters", "@b\u00f6t:example.org"],
            ["with an invalid server name", "@bot:example.org/path"],
            ["longer than 255 bytes", `@${"a".repeat(256 - ":example.org".length)}:example.org`],
        ])("should refuse to invite a user ID which is %s, without asking", async (_, userId) => {
            vi.spyOn(Modal, "createDialog");
            send({ action: "invite", room_id: ROOM_ID, user_id: userId });

            await vi.waitFor(() =>
                expect(lastResponse()).toEqual({ error: { message: "Invalid user_id in request" } }),
            );
            expect(Modal.createDialog).not.toHaveBeenCalled();
            expect(client.invite).not.toHaveBeenCalled();
        });

        it.each([
            ["with historical characters in the localpart", "@Bot!#$_[]~:example.org"],
            ["with a port", "@bot:example.org:8448"],
            ["with an IPv4 server name", "@bot:127.0.0.1"],
            ["with an IPv6 server name and port", "@bot:[::1]:8448"],
            ["of exactly 255 bytes", `@${"a".repeat(255 - "@:example.org".length)}:example.org`],
        ])("should ask about inviting a user ID %s", async (_, userId) => {
            answerInviteDialog(true);
            send({ action: "invite", room_id: ROOM_ID, user_id: userId });

            await vi.waitFor(() => expect(lastResponse()).toEqual({ success: true }));
            expect(Modal.createDialog).toHaveBeenCalledWith(
                IntegrationManagerInviteDialog,
                expect.objectContaining({ userId }),
            );
            expect(client.invite).toHaveBeenCalledWith(ROOM_ID, userId);
        });

        describe("when the room's history visibility changes while the user is asked", () => {
            /** Answers for each time the invite dialog is opened, resolved by the test. */
            let answers: Array<(confirmed: boolean, warnedSharesHistory?: boolean) => void>;

            beforeEach(() => {
                answers = [];
                vi.spyOn(Modal, "createDialog").mockImplementation(
                    () =>
                        ({
                            finished: new Promise((resolve) =>
                                answers.push((confirmed, warnedSharesHistory) =>
                                    resolve([confirmed, warnedSharesHistory]),
                                ),
                            ),
                            close: vi.fn(),
                        }) as unknown as ReturnType<typeof Modal.createDialog>,
                );
            });

            /** Confirms the invite in the dialog opened last, after the history visibility changes to the given one. */
            function confirmAfterChange(visibility: HistoryVisibility, warnedSharesHistory: boolean): void {
                vi.mocked(room.getHistoryVisibility).mockReturnValue(visibility);
                answers.at(-1)!(true, warnedSharesHistory);
            }

            it("should ask again, rather than invite, when the user confirmed without being warned", async () => {
                send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
                confirmAfterChange(HistoryVisibility.Shared, false);

                await vi.waitFor(() => expect(Modal.createDialog).toHaveBeenCalledTimes(2));
                expect(client.invite).not.toHaveBeenCalled();
                expect(lastResponse()).toBeUndefined();

                // The dialog now warns the user, who confirms having seen the warning
                answers[1](true, true);
                await vi.waitFor(() => expect(lastResponse()).toEqual({ success: true }));
                expect(client.invite).toHaveBeenCalledTimes(1);
                expect(client.invite).toHaveBeenCalledWith(ROOM_ID, BOT_ID);
            });

            it("should ask again when the room is no longer known, as the SDK would then share history", async () => {
                send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
                vi.mocked(client.getRoom).mockReturnValue(null);
                answers[0](true, false);

                await vi.waitFor(() => expect(Modal.createDialog).toHaveBeenCalledTimes(2));
                expect(client.invite).not.toHaveBeenCalled();

                // Answer, so that the next test is not refused for having an invite waiting
                answers[1](false);
                await vi.waitFor(() => expect(lastResponse()).toBeDefined());
            });

            it("should not invite when the user declines when asked again", async () => {
                send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
                confirmAfterChange(HistoryVisibility.WorldReadable, false);
                await vi.waitFor(() => expect(Modal.createDialog).toHaveBeenCalledTimes(2));

                answers[1](false);
                await vi.waitFor(() =>
                    expect(lastResponse()).toEqual({ error: { message: "The invite was declined." } }),
                );
                expect(client.invite).not.toHaveBeenCalled();
            });

            it("should refuse further invites while asking again, and ask about them once answered", async () => {
                send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
                confirmAfterChange(HistoryVisibility.Shared, false);
                await vi.waitFor(() => expect(Modal.createDialog).toHaveBeenCalledTimes(2));

                send({ action: "invite", room_id: ROOM_ID, user_id: "@other:example.org" });
                expect(lastResponse()).toEqual({ error: { message: "Another invite is waiting to be confirmed." } });
                expect(Modal.createDialog).toHaveBeenCalledTimes(2);

                answers[1](true, true);
                await vi.waitFor(() => expect(lastResponse()).toEqual({ success: true }));
                send({ action: "invite", room_id: ROOM_ID, user_id: "@other:example.org" });
                expect(Modal.createDialog).toHaveBeenCalledTimes(3);

                // Answer, so that the next test is not refused for having an invite waiting
                answers[2](false);
                await vi.waitFor(() =>
                    expect(lastResponse()).toEqual({ error: { message: "The invite was declined." } }),
                );
            });

            it("should invite when the user confirmed having been warned", async () => {
                send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
                confirmAfterChange(HistoryVisibility.Shared, true);

                await vi.waitFor(() => expect(lastResponse()).toEqual({ success: true }));
                expect(Modal.createDialog).toHaveBeenCalledTimes(1);
                expect(client.invite).toHaveBeenCalledWith(ROOM_ID, BOT_ID);
            });

            it("should invite when the user was warned but history is no longer shared", async () => {
                vi.mocked(room.getHistoryVisibility).mockReturnValue(HistoryVisibility.Shared);
                send({ action: "invite", room_id: ROOM_ID, user_id: BOT_ID });
                confirmAfterChange(HistoryVisibility.Invited, true);

                await vi.waitFor(() => expect(lastResponse()).toEqual({ success: true }));
                expect(Modal.createDialog).toHaveBeenCalledTimes(1);
                expect(client.invite).toHaveBeenCalledWith(ROOM_ID, BOT_ID);
            });
        });
    });

    describe("widgets added on behalf of the integration manager", () => {
        const widget = new ElementWidget({
            id: "wid",
            creatorUserId: "@user:example.org",
            type: "m.custom",
            url: "https://widget.example/",
        });
        const store = SDKContextClass.instance.widgetPermissionStore;
        const setWidgetRequest = {
            action: "set_widget",
            room_id: ROOM_ID,
            widget_id: widget.id,
            type: widget.type,
            url: widget.templateUrl,
        };

        beforeEach(() => {
            localStorage.clear();
            // The integration manager which is open is the one this app is configured with
            SdkConfig.put({
                integrations_ui_url: `${ORIGIN}/ui`,
                integrations_rest_url: `${ORIGIN}/api`,
            });
            IntegrationManagers.sharedInstance().startWatching();
            vi.spyOn(SDKContextClass.instance, "client", "get").mockReturnValue(client);
        });

        afterEach(() => {
            IntegrationManagers.sharedInstance().stopWatching();
            SdkConfig.reset();
        });

        it("should be permitted to load without asking when set by the manager this app is configured with", async () => {
            const setRoomWidget = vi.spyOn(WidgetUtils, "setRoomWidget").mockResolvedValue();

            send(setWidgetRequest);
            await vi.waitFor(() => expect(managerWindow.postMessage).toHaveBeenCalled());

            expect(setRoomWidget).toHaveBeenCalled();
            expect(store.hasLoadPermission(widget, WidgetKind.Room, ROOM_ID)).toBe(true);
            // Only where it was added
            expect(store.hasLoadPermission(widget, WidgetKind.Room, "!other:example.org")).toBe(false);
            expect(store.hasLoadPermission(widget, WidgetKind.Account)).toBe(false);
        });

        it("should be permitted to load without asking when added to the user's account", async () => {
            const setUserWidget = vi.spyOn(WidgetUtils, "setUserWidget").mockResolvedValue();

            send({ ...setWidgetRequest, userWidget: true });
            await vi.waitFor(() => expect(managerWindow.postMessage).toHaveBeenCalled());

            expect(setUserWidget).toHaveBeenCalled();
            expect(store.hasLoadPermission(widget, WidgetKind.Account)).toBe(true);
            expect(store.hasLoadPermission(widget, WidgetKind.Room, ROOM_ID)).toBe(false);
        });

        it("should not be permitted to load without asking when a widget is removed", async () => {
            vi.spyOn(WidgetUtils, "setRoomWidget").mockResolvedValue();

            send({ ...setWidgetRequest, url: null });
            await vi.waitFor(() => expect(managerWindow.postMessage).toHaveBeenCalled());

            expect(store.hasLoadPermission(widget, WidgetKind.Room, ROOM_ID)).toBe(false);
        });

        it("should not be permitted to load without asking when set by a manager the homeserver chose", async () => {
            // The user's account data, which the homeserver controls, names another manager, which takes priority
            const otherOrigin = "https://attacker.example";
            vi.spyOn(WidgetUtils, "getIntegrationManagerWidgets").mockReturnValue([
                {
                    id: "manager",
                    content: {
                        type: "m.integration_manager",
                        url: `${otherOrigin}/ui`,
                        data: { api_url: otherOrigin },
                    },
                } as unknown as UserWidget,
            ]);
            IntegrationManagers.sharedInstance().stopWatching();
            IntegrationManagers.sharedInstance().startWatching();
            const setRoomWidget = vi.spyOn(WidgetUtils, "setRoomWidget").mockResolvedValue();

            // That other manager is the one which is opened, and so the one whose requests are handled
            const otherManagerWindow = makeFrame();
            ScalarMessaging.startListening({ window: otherManagerWindow, origin: otherOrigin, roomId: ROOM_ID });
            send(setWidgetRequest, { source: otherManagerWindow, origin: otherOrigin });
            await vi.waitFor(() => expect(otherManagerWindow.postMessage).toHaveBeenCalled());

            // The widget is still added, as before, but the user is asked before it loads
            expect(setRoomWidget).toHaveBeenCalled();
            expect(store.hasLoadPermission(widget, WidgetKind.Room, ROOM_ID)).toBe(false);

            ScalarMessaging.stopListening(otherManagerWindow);
        });

        it("should not be permitted to load without asking when sent as a state event", async () => {
            const sendStateEvent = vi.spyOn(client, "sendStateEvent").mockResolvedValue({ event_id: "$event" });

            send({
                action: "send_event",
                room_id: ROOM_ID,
                type: "im.vector.modular.widgets",
                state_key: widget.id,
                content: { type: widget.type, url: widget.templateUrl },
            });
            await vi.waitFor(() => expect(managerWindow.postMessage).toHaveBeenCalled());

            // Only widgets set as such are ones the user picked: arbitrary events are not looked into
            expect(sendStateEvent).toHaveBeenCalled();
            expect(store.hasLoadPermission(widget, WidgetKind.Room, ROOM_ID)).toBe(false);
        });
    });
});
