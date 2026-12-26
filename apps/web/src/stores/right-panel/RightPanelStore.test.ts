/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, afterEach, beforeEach, type MockedObject } from "vitest";
import { type MatrixClient, EventType, MatrixEvent, MsgType, type Room, RoomMember } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import { MatrixClientPeg } from "../../MatrixClientPeg";
import DMRoomMap from "../../utils/DMRoomMap";
import { Action } from "../../dispatcher/actions";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { type ActiveRoomChangedPayload } from "../../dispatcher/payloads/ActiveRoomChangedPayload";
import RightPanelStore from "./RightPanelStore";
import { RightPanelPhases } from "./RightPanelStorePhases";
import { convertToStatePanel, convertToStorePanel } from "./RightPanelStoreIPanelState";
import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";
import { pendingVerificationRequestForUser } from "../../verification.ts";

vi.mock("../../verification");

describe("RightPanelStore", () => {
    // The store persists its own phase history, which would otherwise carry across rooms and tests.
    // Everything else is left alone so tests can write real settings.
    const realSetValue = SettingsStore.setValue.bind(SettingsStore);
    vi.spyOn(SettingsStore, "setValue").mockImplementation((name, ...args) =>
        name === "RightPanel.phases" ? Promise.resolve() : realSetValue(name, ...args),
    );

    const store = RightPanelStore.instance;
    let cli: MockedObject<MatrixClient>;
    beforeEach(() => {
        stubClient();
        cli = vi.mocked(MatrixClientPeg.safeGet());
        DMRoomMap.makeShared(cli);

        // Make sure we start with a clean store
        store.reset();
        store.useUnitTestClient(cli);
    });

    // Stops anything the store persists, or a setting a test writes, leaking into the next one.
    afterEach(() => {
        SettingsStore.reset();
    });

    const viewRoom = async (roomId: string) => {
        const roomChanged = new Promise<void>((resolve) => {
            const ref = defaultDispatcher.register((payload) => {
                if (payload.action === Action.ActiveRoomChanged && payload.newRoomId === roomId) {
                    defaultDispatcher.unregister(ref);
                    resolve();
                }
            });
        });

        defaultDispatcher.dispatch<ActiveRoomChangedPayload>({
            action: Action.ActiveRoomChanged,
            oldRoomId: null,
            newRoomId: roomId,
        });

        await roomChanged;
    };

    const setCard = (roomId: string, phase: RightPanelPhases) => store.setCard({ phase }, true, roomId);

    describe("isOpen", () => {
        it("is false if no rooms are open", () => {
            expect(store.isOpen).toEqual(false);
        });
        it("is false if a room other than the current room is open", async () => {
            await viewRoom("!1:example.org");
            setCard("!2:example.org", RightPanelPhases.RoomSummary);
            expect(store.isOpen).toEqual(false);
        });
        it("is true if the current room is open", async () => {
            await viewRoom("!1:example.org");
            setCard("!1:example.org", RightPanelPhases.RoomSummary);
            expect(store.isOpen).toEqual(true);
        });
    });

    describe("currentCard", () => {
        it("has a phase of null if nothing is open", () => {
            expect(store.currentCard.phase).toEqual(null);
        });
        it("has a phase of null if the panel is open but in another room", async () => {
            await viewRoom("!1:example.org");
            setCard("!2:example.org", RightPanelPhases.RoomSummary);
            expect(store.currentCard.phase).toEqual(null);
        });
        it("reflects the phase of the current room", async () => {
            await viewRoom("!1:example.org");
            setCard("!1:example.org", RightPanelPhases.RoomSummary);
            expect(store.currentCard.phase).toEqual(RightPanelPhases.RoomSummary);
        });
    });

    describe("setCard", () => {
        it("does nothing if given no room ID and not viewing a room", () => {
            store.setCard({ phase: RightPanelPhases.RoomSummary }, true);
            expect(store.isOpen).toEqual(false);
            expect(store.currentCard.phase).toEqual(null);
        });
        it("does nothing if given an invalid state", async () => {
            await viewRoom("!1:example.org");
            // Needs a member specified to be valid
            store.setCard({ phase: RightPanelPhases.MemberInfo }, true, "!1:example.org");
            expect(store.roomPhaseHistory).toEqual([]);
        });
        it("only creates a single history entry if given the same card twice", async () => {
            await viewRoom("!1:example.org");
            store.setCard({ phase: RightPanelPhases.RoomSummary }, true, "!1:example.org");
            store.setCard({ phase: RightPanelPhases.RoomSummary }, true, "!1:example.org");
            expect(store.roomPhaseHistory).toEqual([{ phase: RightPanelPhases.RoomSummary, state: {} }]);
        });
        it("opens the panel in the given room with the correct phase", () => {
            store.setCard({ phase: RightPanelPhases.RoomSummary }, true, "!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(true);
            expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.RoomSummary);
        });
        it("reopens a closed panel when the card already at the top is given new state", async () => {
            await viewRoom("!1:example.org");
            const cardForEvent = (eventId: string) => ({
                phase: RightPanelPhases.Timeline,
                state: { initialEvent: { getId: () => eventId } as unknown as MatrixEvent },
            });

            store.setCard(cardForEvent("$one"), true, "!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(true);

            store.hide("!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(false);

            // Same phase, different state: the panel has to come back, not just swap state behind a
            // hidden panel. This is what selecting a second file to view does.
            store.setCard(cardForEvent("$two"), true, "!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(true);
            expect(store.currentCardForRoom("!1:example.org").state?.initialEvent?.getId()).toEqual("$two");
        });
        describe("DocumentViewer", () => {
            const mkEvent = (id = "$document", mimetype = "application/pdf", body = "spec.pdf"): MatrixEvent =>
                new MatrixEvent({
                    event_id: id,
                    room_id: "!1:example.org",
                    sender: "@user:example.org",
                    type: EventType.RoomMessage,
                    content: { body, msgtype: MsgType.File, url: "mxc://example.org/document", info: { mimetype } },
                });
            const documentCard = {
                phase: RightPanelPhases.DocumentViewer,
                state: { documentViewer: { event: mkEvent() } },
            };

            it("drops a card with no event to display", async () => {
                await viewRoom("!1:example.org");

                store.setCard({ phase: RightPanelPhases.DocumentViewer }, true, "!1:example.org");

                expect(store.roomPhaseHistory).toEqual([]);
            });

            it("opens the card for the event when the open action is dispatched", async () => {
                await viewRoom("!1:example.org");
                const event = mkEvent();

                defaultDispatcher.dispatch({ action: Action.OpenDocumentViewer, event }, true);

                expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.DocumentViewer);
                expect(store.currentCardForRoom("!1:example.org").state?.documentViewer).toEqual({ event });
                expect(store.isOpenForRoom("!1:example.org")).toEqual(true);
            });

            it("opens the card for a file in the viewed room when the open action is dispatched", async () => {
                await viewRoom("!1:example.org");
                const file = { mimetype: "application/pdf", name: "spec.pdf", blob: vi.fn() };

                defaultDispatcher.dispatch({ action: Action.OpenDocumentViewer, file }, true);

                expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.DocumentViewer);
                expect(store.currentCardForRoom("!1:example.org").state?.documentViewer).toEqual({ file });
                expect(store.isOpenForRoom("!1:example.org")).toEqual(true);
            });

            it("does not restore a file card, since the file cannot be persisted", () => {
                const fileCard = {
                    phase: RightPanelPhases.DocumentViewer,
                    state: { documentViewer: { file: { mimetype: "application/pdf", blob: vi.fn() } } },
                };
                const room = { findEventById: vi.fn(), getMember: vi.fn() } as unknown as Room;

                const restored = convertToStatePanel(convertToStorePanel({ isOpen: true, history: [fileCard] }), room);

                // With neither an event nor a file, the store drops the card on load.
                expect(restored?.history[0].state?.documentViewer).toBeUndefined();
            });

            it("stacks the viewer on an open thread so back returns to it", async () => {
                await viewRoom("!1:example.org");
                const threadHeadEvent = { getId: () => "$thread" } as unknown as MatrixEvent;
                store.setCard(
                    { phase: RightPanelPhases.ThreadView, state: { threadHeadEvent } },
                    true,
                    "!1:example.org",
                );
                const event = mkEvent();

                defaultDispatcher.dispatch({ action: Action.OpenDocumentViewer, event }, true);

                expect(store.roomPhaseHistory.map((card) => card.phase)).toEqual([
                    RightPanelPhases.ThreadView,
                    RightPanelPhases.DocumentViewer,
                ]);

                store.popCard("!1:example.org");
                expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.ThreadView);
                expect(store.currentCardForRoom("!1:example.org").state?.threadHeadEvent).toBe(threadHeadEvent);
            });

            it("replaces the document rather than stacking a second viewer", async () => {
                await viewRoom("!1:example.org");
                store.setCard({ phase: RightPanelPhases.FilePanel }, true, "!1:example.org");
                defaultDispatcher.dispatch({ action: Action.OpenDocumentViewer, event: mkEvent("$one") }, true);
                const second = mkEvent("$two");
                defaultDispatcher.dispatch({ action: Action.OpenDocumentViewer, event: second }, true);

                expect(store.roomPhaseHistory.map((card) => card.phase)).toEqual([
                    RightPanelPhases.FilePanel,
                    RightPanelPhases.DocumentViewer,
                ]);
                expect(store.currentCardForRoom("!1:example.org").state?.documentViewer).toEqual({ event: second });
            });

            it("does not stack the viewer on a closed panel", async () => {
                await viewRoom("!1:example.org");
                store.setCard({ phase: RightPanelPhases.FilePanel }, true, "!1:example.org");
                store.hide("!1:example.org");
                const event = mkEvent();

                defaultDispatcher.dispatch({ action: Action.OpenDocumentViewer, event }, true);

                expect(store.roomPhaseHistory.map((card) => card.phase)).toEqual([RightPanelPhases.DocumentViewer]);
                expect(store.isOpenForRoom("!1:example.org")).toEqual(true);
            });

            it("keeps a card with an event to display", async () => {
                await viewRoom("!1:example.org");

                store.setCard(documentCard, true, "!1:example.org");

                expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.DocumentViewer);
            });

            it.each([
                { description: "missing", event: undefined, viewable: false },
                {
                    description: "still encrypted",
                    event: new MatrixEvent({ event_id: "$document", type: EventType.RoomEncrypted, content: {} }),
                    viewable: false,
                },
                { description: "unsupported", event: mkEvent("$document", "text/plain", "notes.txt"), viewable: false },
                { description: "redacted", event: mkEvent(), viewable: false, redacted: true },
                { description: "PDF", event: mkEvent(), viewable: true },
                { description: "Markdown", event: mkEvent("$document", "text/markdown", "README.md"), viewable: true },
            ])("restores a stored document only if viewable ($description)", async ({ event, viewable, redacted }) => {
                const roomId = "!1:example.org";
                await viewRoom(roomId);
                store.setCard(documentCard, true, roomId);

                const stored = convertToStorePanel({ isOpen: true, history: store.roomPhaseHistory });
                expect(stored?.history).toEqual([
                    {
                        phase: RightPanelPhases.DocumentViewer,
                        state: expect.objectContaining({ documentViewerEventId: "$document" }),
                    },
                ]);
                // Phase writes are mocked in this suite; explicitly persist the serialized card.
                await realSetValue("RightPanel.phases", roomId, SettingLevel.ROOM_DEVICE, stored);
                const room = cli.getRoom(roomId)!;
                vi.spyOn(room, "findEventById").mockReturnValue(event);
                cli.getRoom.mockReturnValue(room);
                if (redacted && event) vi.spyOn(event, "isRedacted").mockReturnValue(true);

                store.reset();
                await viewRoom(roomId);

                expect(store.isOpenForRoom(roomId)).toBe(viewable);
                if (viewable) {
                    expect(store.roomPhaseHistory).toEqual([
                        {
                            phase: RightPanelPhases.DocumentViewer,
                            state: expect.objectContaining({ documentViewer: { event } }),
                        },
                    ]);
                } else {
                    expect(store.roomPhaseHistory).toEqual([]);
                }
            });
        });
        it("history is generated for certain phases", async () => {
            await viewRoom("!1:example.org");
            // Setting the memberlist card should also generate a history with room summary card
            store.setCard({ phase: RightPanelPhases.MemberList }, true, "!1:example.org");
            expect(store.roomPhaseHistory).toEqual([
                { phase: RightPanelPhases.RoomSummary, state: {} },
                { phase: RightPanelPhases.MemberList, state: {} },
            ]);
        });
    });

    describe("setCards", () => {
        it("overwrites history", async () => {
            await viewRoom("!1:example.org");
            store.setCard({ phase: RightPanelPhases.MemberList }, true, "!1:example.org");
            store.setCards(
                [{ phase: RightPanelPhases.RoomSummary }, { phase: RightPanelPhases.PinnedMessages }],
                true,
                "!1:example.org",
            );
            expect(store.roomPhaseHistory).toEqual([
                { phase: RightPanelPhases.RoomSummary, state: {} },
                { phase: RightPanelPhases.PinnedMessages, state: {} },
            ]);
        });
    });

    describe("pushCard", () => {
        it("does nothing if given no room ID and not viewing a room", () => {
            store.pushCard({ phase: RightPanelPhases.RoomSummary }, true);
            expect(store.isOpen).toEqual(false);
            expect(store.currentCard.phase).toEqual(null);
        });
        it("opens the panel in the given room with the correct phase", () => {
            store.pushCard({ phase: RightPanelPhases.RoomSummary }, true, "!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(true);
            expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.RoomSummary);
        });
        it("appends the phase to any phases that were there before", async () => {
            await viewRoom("!1:example.org");
            store.setCard({ phase: RightPanelPhases.RoomSummary }, true, "!1:example.org");
            store.pushCard({ phase: RightPanelPhases.PinnedMessages }, true, "!1:example.org");
            expect(store.roomPhaseHistory).toEqual([
                { phase: RightPanelPhases.RoomSummary, state: {} },
                { phase: RightPanelPhases.PinnedMessages, state: {} },
            ]);
        });
    });

    describe("popCard", () => {
        it("removes the most recent card", () => {
            store.setCards(
                [{ phase: RightPanelPhases.RoomSummary }, { phase: RightPanelPhases.PinnedMessages }],
                true,
                "!1:example.org",
            );
            expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.PinnedMessages);
            store.popCard("!1:example.org");
            expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.RoomSummary);
        });
    });

    describe("togglePanel", () => {
        it("does nothing if the room has no phase to open to", () => {
            expect(store.isOpenForRoom("!1:example.org")).toEqual(false);
            store.togglePanel("!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(false);
        });
        it("works if a room is specified", () => {
            store.setCard({ phase: RightPanelPhases.RoomSummary }, true, "!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(true);
            store.togglePanel("!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(false);
            store.togglePanel("!1:example.org");
            expect(store.isOpenForRoom("!1:example.org")).toEqual(true);
        });
        it("operates on the current room if no room is specified", async () => {
            await viewRoom("!1:example.org");
            store.setCard({ phase: RightPanelPhases.RoomSummary }, true);
            expect(store.isOpen).toEqual(true);
            store.togglePanel(null);
            expect(store.isOpen).toEqual(false);
            store.togglePanel(null);
            expect(store.isOpen).toEqual(true);
        });
    });

    it("doesn't restore member info cards when switching back to a room", async () => {
        await viewRoom("!1:example.org");
        store.setCards(
            [
                {
                    phase: RightPanelPhases.MemberList,
                },
                {
                    phase: RightPanelPhases.MemberInfo,
                    state: { member: new RoomMember("!1:example.org", "@alice:example.org") },
                },
            ],
            true,
            "!1:example.org",
        );
        expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.MemberInfo);

        // Switch away and back
        await viewRoom("!2:example.org");
        await viewRoom("!1:example.org");
        expect(store.currentCardForRoom("!1:example.org").phase).toEqual(RightPanelPhases.MemberList);
    });

    it("should redirect to verification if set to phase MemberInfo for a user with a pending verification", async () => {
        const member = new RoomMember("!1:example.org", "@alice:example.org");
        const verificationRequest = { mockVerificationRequest: true } as any;
        vi.mocked(pendingVerificationRequestForUser).mockReturnValue(verificationRequest);
        await viewRoom("!1:example.org");
        store.setCard(
            {
                phase: RightPanelPhases.MemberInfo,
                state: { member },
            },
            true,
            "!1:example.org",
        );
        expect(store.currentCard).toEqual({
            phase: RightPanelPhases.EncryptionPanel,
            state: { member, verificationRequest },
        });
    });
});
