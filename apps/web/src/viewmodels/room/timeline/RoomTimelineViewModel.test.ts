/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import {
    Direction,
    EventStatus,
    EventType,
    MatrixEvent,
    MatrixEventEvent,
    PendingEventOrdering,
    ReceiptType,
    RelationType,
    Room,
    RoomEvent,
    RoomStateEvent,
    TimelineWindow,
    type EventTimeline,
    type IEventRelation,
    type MatrixClient,
} from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { type TimelineItem } from "@element-hq/web-shared-components";
import { createTestClient, mkEvent, mkMembership, mkMessage } from "test-utils";

import SettingsStore from "../../../settings/SettingsStore";
import { RoomTimelineViewModel } from "./RoomTimelineViewModel";

vi.mock("../../../settings/SettingsStore");

const ROOM_ID = "!room:example.org";
const USER_ID = "@alice:example.org";
const OTHER_USER_ID = "@bob:example.org";

describe("RoomTimelineViewModel", () => {
    let client: MatrixClient;
    let room: Room;
    let vms: RoomTimelineViewModel[];

    /** A plain text message. Pass `ts` when a test cares which day it landed on. */
    const makeMessage = (id: string, opts: { user?: string; ts?: number; msg?: string } = {}): MatrixEvent =>
        mkMessage({
            room: ROOM_ID,
            user: opts.user ?? USER_ID,
            msg: opts.msg ?? `message ${id}`,
            event: true,
            id,
            ts: opts.ts,
        });

    /**
     * A message that is encrypted and has not decrypted yet, so the view model holds it back.
     * Call the returned `decrypt()` to make it readable and fire the SDK's Decrypted event.
     */
    const makeEncryptedPending = (id: string): { event: MatrixEvent; decrypt: () => void } => {
        const event = makeMessage(id);
        let decrypted = false;
        vi.spyOn(event, "getWireType").mockReturnValue(EventType.RoomMessageEncrypted);
        vi.spyOn(event, "isEncrypted").mockReturnValue(true);
        vi.spyOn(event, "isDecryptionFailure").mockReturnValue(false);
        vi.spyOn(event, "getClearContent").mockImplementation(() => (decrypted ? { body: "secret" } : null) as any);
        return {
            event,
            decrypt: () => {
                decrypted = true;
                client.emit(MatrixEventEvent.Decrypted, event);
            },
        };
    };

    /** Put `events` into the room's live timeline, oldest first. */
    const seedTimeline = (events: MatrixEvent[]): void => {
        const timelineSet = room.getUnfilteredTimelineSet();
        for (const event of events) {
            timelineSet.addLiveEvent(event, { addToState: false });
        }
    };

    /** Construct, start, and let the async initial load settle. */
    const createStartedViewModel = async (initialEventId?: string): Promise<RoomTimelineViewModel> => {
        const vm = new RoomTimelineViewModel({ client, room, initialEventId });
        vms.push(vm);
        vm.start();
        await vi.waitFor(() => expect(vm.getSnapshot().items.length).toBeGreaterThan(0));
        return vm;
    };

    const eventKeys = (items: TimelineItem[]): string[] => items.filter((i) => i.kind === "event").map((i) => i.key);

    const kinds = (items: TimelineItem[]): string[] => items.map((i) => i.kind);

    /** Position of a message in the rendered list, which also contains date separators etc. */
    const indexOfKey = (items: TimelineItem[], key: string): number => items.findIndex((i) => i.key === key);

    beforeEach(() => {
        vms = [];
        client = createTestClient();
        room = new Room(ROOM_ID, client, USER_ID, { pendingEventOrdering: PendingEventOrdering.Detached });
        vi.spyOn(client, "getRoom").mockReturnValue(room);

        // The only two settings the view model reads, at their real-world defaults. A test that
        // cares about either one overrides this.
        vi.mocked(SettingsStore).getValue.mockImplementation((key): any => {
            if (key === "sendReadReceipts") return true;
            if (key === "showHiddenEventsInTimeline") return false;
            return undefined;
        });
        vi.mocked(SettingsStore).watchSetting.mockReturnValue("watch-ref");
        vi.mocked(SettingsStore).unwatchSetting.mockImplementation(() => {});

        localStorage.clear();
    });

    afterEach(() => {
        for (const vm of vms) vm.dispose();
        vi.restoreAllMocks();
        vi.clearAllMocks();
        localStorage.clear();
    });

    describe("lifecycle", () => {
        it("does not subscribe or load until start() is called", () => {
            // Constructing must stay side-effect free: React StrictMode builds two
            // instances and throws one away, and anything subscribed here would leak.
            // Counted on AccountData because only the view model listens for that —
            // Room.timeline also has listeners from the SDK's own timeline plumbing.
            const before = room.listenerCount(RoomEvent.AccountData);

            const vm = new RoomTimelineViewModel({ client, room });
            vms.push(vm);

            expect(room.listenerCount(RoomEvent.AccountData)).toBe(before);
            expect(vm.getSnapshot().items).toEqual([]);

            vm.start();

            expect(room.listenerCount(RoomEvent.AccountData)).toBeGreaterThan(before);
        });

        it("ignores a second start()", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            const itemsAfterFirstStart = vm.getSnapshot().items;

            vm.start();

            expect(vm.getSnapshot().items).toBe(itemsAfterFirstStart);
        });

        it("ignores start() after dispose", () => {
            const vm = new RoomTimelineViewModel({ client, room });
            vms.push(vm);
            vm.dispose();

            vm.start();

            expect(vm.getSnapshot().items).toEqual([]);
        });
    });

    describe("initial load", () => {
        it("publishes the room's messages as event items", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);

            const vm = await createStartedViewModel();

            expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$b", "$c"]);
        });

        it("reports being at the live end when loading live", async () => {
            seedTimeline([makeMessage("$a")]);

            const vm = await createStartedViewModel();

            expect(vm.getSnapshot().atLiveEnd).toBe(true);
        });

        it("highlights and anchors the permalink event it was opened on", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);

            const vm = await createStartedViewModel("$b");

            const snapshot = vm.getSnapshot();
            expect(snapshot.highlightedEventId).toBe("$b");
            expect(snapshot.pendingAnchor).toEqual({ targetKey: "$b", align: "center" });
        });
    });

    describe("item projection", () => {
        it("groups consecutive messages from the same sender as continuations", async () => {
            seedTimeline([
                makeMessage("$a", { user: USER_ID }),
                makeMessage("$b", { user: USER_ID }),
                makeMessage("$c", { user: OTHER_USER_ID }),
            ]);

            const vm = await createStartedViewModel();

            const events = vm.getSnapshot().items.filter((i) => i.kind === "event");
            expect(events.map((e) => e.continuation)).toEqual([false, true, false]);
        });

        it("marks the last message of a sender's run so its group can be closed off", async () => {
            seedTimeline([
                makeMessage("$a", { user: USER_ID }),
                makeMessage("$b", { user: USER_ID }),
                makeMessage("$c", { user: OTHER_USER_ID }),
            ]);

            const vm = await createStartedViewModel();

            const events = vm.getSnapshot().items.filter((i) => i.kind === "event");
            expect(events.map((e) => e.lastInSection)).toEqual([false, true, true]);
        });

        it("separates messages sent on different days", async () => {
            const day1 = new Date("2026-03-01T10:00:00Z").getTime();
            const day2 = new Date("2026-03-02T10:00:00Z").getTime();
            seedTimeline([makeMessage("$a", { ts: day1 }), makeMessage("$b", { ts: day2 })]);

            const vm = await createStartedViewModel();

            // One separator per distinct day, each immediately before its first message.
            const items = vm.getSnapshot().items;
            const separators = items.filter((i) => i.kind === "date-separator");
            expect(separators.length).toBeGreaterThanOrEqual(1);
            const day2SeparatorIndex = items.findIndex((i) => i.kind === "date-separator" && items.indexOf(i) > 0);
            expect(items[day2SeparatorIndex + 1]?.key).toBe("$b");
        });

        it("places a read marker after the last message the user has read", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);
            room.addAccountData([
                new MatrixEvent({
                    type: EventType.FullyRead,
                    room_id: ROOM_ID,
                    content: { event_id: "$b" },
                }),
            ]);

            const vm = await createStartedViewModel();

            const items = vm.getSnapshot().items;
            const markerIndex = items.findIndex((i) => i.kind === "read-marker");
            expect(markerIndex).toBeGreaterThan(-1);
            expect(items[markerIndex - 1].key).toBe("$b");
        });
    });

    describe("start of the room", () => {
        /** The event that created the room, as it appears in the timeline. */
        const makeCreateEvent = (): MatrixEvent =>
            new MatrixEvent({
                type: EventType.RoomCreate,
                state_key: "",
                event_id: "$create",
                room_id: ROOM_ID,
                sender: USER_ID,
                content: { room_version: "11" },
                origin_server_ts: Date.now(),
            });

        it("puts the room intro after the create event", async () => {
            seedTimeline([makeCreateEvent(), makeMessage("$a"), makeMessage("$b")]);

            const vm = await createStartedViewModel();

            const items = vm.getSnapshot().items;
            const introIndex = indexOfKey(items, "room-intro");
            expect(items[introIndex]?.kind).toBe("room-intro");
            expect(introIndex).toBeLessThan(indexOfKey(items, "$a"));
            // The date separator for the room's first day comes before the intro.
            expect(items[0].kind).toBe("date-separator");
            expect(kinds(items)).not.toContain("history-unavailable");
        });

        /** A state event sent by the room's creator. */
        const makeStateEvent = (id: string, type: string, content: object, stateKey = ""): MatrixEvent =>
            new MatrixEvent({
                type,
                state_key: stateKey,
                event_id: id,
                room_id: ROOM_ID,
                sender: USER_ID,
                content,
                origin_server_ts: Date.now(),
            });
        const makeEncryptionEvent = (): MatrixEvent =>
            makeStateEvent("$encryption", EventType.RoomEncryption, { algorithm: "m.megolm.v1.aes-sha2" });

        it("shows encryption being turned on during setup above the intro, as the old timeline does", async () => {
            seedTimeline([
                makeCreateEvent(),
                makeStateEvent("$topic", EventType.RoomTopic, { topic: "Topic" }),
                makeEncryptionEvent(),
                makeStateEvent("$name", EventType.RoomName, { name: "Room" }),
                makeMessage("$a"),
            ]);

            const vm = await createStartedViewModel();

            const keys = vm.getSnapshot().items.map((item) => item.key);
            expect(keys.filter((key) => !key.startsWith("date-"))).toEqual([
                "$encryption",
                "room-intro",
                "$topic",
                "$name",
                "$a",
            ]);
        });

        it("keeps the read marker at the encryption event's position in the timeline, not above the intro", async () => {
            seedTimeline([
                makeCreateEvent(),
                makeStateEvent("$topic", EventType.RoomTopic, { topic: "Topic" }),
                makeEncryptionEvent(),
                makeMessage("$a"),
            ]);
            room.addAccountData([
                new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$encryption" } }),
            ]);

            const vm = await createStartedViewModel();

            const keys = vm.getSnapshot().items.map((item) => item.key);
            expect(keys.filter((key) => !key.startsWith("date-"))).toEqual([
                "$encryption",
                "room-intro",
                "$topic",
                "read-marker",
                "$a",
            ]);
        });

        it("leaves encryption turned on after setup at its position in the timeline", async () => {
            seedTimeline([
                makeCreateEvent(),
                makeStateEvent("$topic", EventType.RoomTopic, { topic: "Topic" }),
                // Anyone else's membership ends the setup.
                makeStateEvent("$invite", EventType.RoomMember, { membership: KnownMembership.Invite }, OTHER_USER_ID),
                makeEncryptionEvent(),
            ]);

            const vm = await createStartedViewModel();

            const keys = vm.getSnapshot().items.map((item) => item.key);
            expect(keys.filter((key) => !key.startsWith("date-"))).toEqual([
                "room-intro",
                "$topic",
                "$invite",
                "$encryption",
            ]);
        });

        it("explains that earlier messages can't be seen when the start of the room is out of reach", async () => {
            // Nothing older to fetch, yet no create event: the server stopped short of the start.
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);

            const vm = await createStartedViewModel();

            expect(kinds(vm.getSnapshot().items)).toEqual(["date-separator", "history-unavailable", "event", "event"]);
        });

        it("shows neither while older messages can still be fetched", async () => {
            vi.spyOn(TimelineWindow.prototype, "canPaginate").mockImplementation(
                (direction) => direction === Direction.Backward,
            );
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);

            const vm = await createStartedViewModel();

            expect(kinds(vm.getSnapshot().items)).toEqual(["event", "event"]);
        });
    });

    describe("live messages", () => {
        it("adds a message that arrives while the timeline is open", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();

            const incoming = makeMessage("$b");
            room.getUnfilteredTimelineSet().addLiveEvent(incoming, { addToState: false });
            room.emit(RoomEvent.Timeline, incoming, room, false, false, {
                timeline: room.getLiveTimeline(),
                liveEvent: true,
            } as any);

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("$b"));
        });
    });

    describe("pagination", () => {
        it("asks for older messages when the top of the list is reached", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            // Pagination is suppressed until the initial placement settles, so report
            // that first — as the view does before the user can scroll.
            vm.onAnchorReached();
            const paginate = vi.spyOn((vm as any).timelineWindow, "paginate").mockResolvedValue(false);
            vi.spyOn((vm as any).timelineWindow, "canPaginate").mockImplementation(
                (...args: unknown[]) => args[0] === Direction.Backward,
            );

            vm.onStartReached();

            await vi.waitFor(() => expect(paginate).toHaveBeenCalledWith(Direction.Backward, expect.any(Number)));
        });

        it("does not ask for older messages once the start of the room is loaded", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const paginate = vi.spyOn((vm as any).timelineWindow, "paginate").mockResolvedValue(false);
            vi.spyOn((vm as any).timelineWindow, "canPaginate").mockReturnValue(false);

            vm.onStartReached();

            expect(paginate).not.toHaveBeenCalled();
        });

        it("shows a loading spinner in the list while older messages are fetched", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            let resolvePaginate: (v: boolean) => void = () => {};
            vi.spyOn((vm as any).timelineWindow, "paginate").mockReturnValue(
                new Promise<boolean>((resolve) => {
                    resolvePaginate = resolve;
                }),
            );
            vi.spyOn((vm as any).timelineWindow, "canPaginate").mockImplementation(
                (...args: unknown[]) => args[0] === Direction.Backward,
            );

            vm.onStartReached();

            // The spinner is a real list item so it reserves scroll space.
            await vi.waitFor(() => expect(kinds(vm.getSnapshot().items)).toContain("loading"));
            resolvePaginate(false);
        });
    });

    describe("pagination (continued)", () => {
        /** Point the window's paginate/canPaginate at test doubles. */
        const stubWindow = (
            vm: RoomTimelineViewModel,
            opts: { canPaginate: Direction[]; paginate?: () => Promise<boolean> },
        ): { paginate: ReturnType<typeof vi.fn> } => {
            const tw = (vm as any).timelineWindow;
            const paginate = vi.fn(opts.paginate ?? (() => Promise.resolve(false)));
            vi.spyOn(tw, "paginate").mockImplementation(paginate);
            vi.spyOn(tw, "canPaginate").mockImplementation((...args: unknown[]) =>
                opts.canPaginate.includes(args[0] as Direction),
            );
            return { paginate };
        };

        it("asks for newer messages when the bottom of the list is reached", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const { paginate } = stubWindow(vm, { canPaginate: [Direction.Forward] });

            vm.onEndReached();

            await vi.waitFor(() => expect(paginate).toHaveBeenCalledWith(Direction.Forward, expect.any(Number)));
        });

        it("does not ask for newer messages once the latest is loaded", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const { paginate } = stubWindow(vm, { canPaginate: [] });

            vm.onEndReached();

            expect(paginate).not.toHaveBeenCalled();
        });

        it("re-runs a fetch for an edge report that arrived while one was already in flight", async () => {
            // The view only reports reaching the end when something has changed, and what
            // it compares can look the same either side of a fetch — so it may never ask
            // again. Dropping the request would leave the timeline stuck at the top.
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            let release!: () => void;
            const gate = new Promise<boolean>((resolve) => {
                release = () => resolve(false);
            });
            let calls = 0;
            const { paginate } = stubWindow(vm, {
                canPaginate: [Direction.Backward],
                paginate: () => (++calls === 1 ? gate : Promise.resolve(false)),
            });

            vm.onStartReached();
            await vi.waitFor(() => expect(paginate).toHaveBeenCalledTimes(1));
            vm.onStartReached(); // lands while the first fetch is still running
            release(); // first fetch settles, having found nothing new

            await vi.waitFor(() => expect(paginate).toHaveBeenCalledTimes(2));
        });

        it("clears the spinner when fetching fails", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            stubWindow(vm, {
                canPaginate: [Direction.Backward],
                paginate: () => Promise.reject(new Error("network went away")),
            });

            vm.onStartReached();

            // The failure must not leave a spinner stuck in the list forever.
            await vi.waitFor(() => expect(kinds(vm.getSnapshot().items)).not.toContain("loading"));
        });

        it("waits for a fetched message to decrypt before showing it", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();

            const tw = (vm as any).timelineWindow;
            const existing = tw.getEvents();
            const { event: encrypted, decrypt } = makeEncryptedPending("$enc");
            let fetched = false;
            vi.spyOn(tw, "canPaginate").mockImplementation((...a: unknown[]) => a[0] === Direction.Backward);
            vi.spyOn(tw, "paginate").mockImplementation(async () => {
                fetched = true;
                return false;
            });
            vi.spyOn(tw, "getEvents").mockImplementation(() => (fetched ? [encrypted, ...existing] : existing));

            vm.onStartReached();
            // Let the fetch land, then decrypt while the view model is still waiting on it.
            await vi.waitFor(() => expect(fetched).toBe(true));
            decrypt();

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("$enc"));
        });
    });

    describe("scroll reporting", () => {
        it("clears the pending anchor once the view reports it has arrived", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel("$a");
            expect(vm.getSnapshot().pendingAnchor).not.toBeNull();

            vm.onAnchorReached();

            expect(vm.getSnapshot().pendingAnchor).toBeNull();
        });

        it("tracks whether the view is scrolled to the bottom", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();

            vm.onAtBottomStateChange(true);
            expect(vm.getSnapshot().isAtBottom).toBe(true);

            vm.onAtBottomStateChange(false);
            expect(vm.getSnapshot().isAtBottom).toBe(false);
        });
    });

    describe("jumping to the latest message", () => {
        it("scrolls straight there when the newest message is already loaded", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const scrollNow = vi.fn();

            vm.onJumpToLive(scrollNow);

            // Already at the live end, so no reload is needed — scroll immediately.
            expect(scrollNow).toHaveBeenCalledWith({ targetKey: "$b", align: "end" });
        });
    });

    describe("a jump asked for while a load is running", () => {
        it("waits for the load, then works from the messages it loaded", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);
            room.addAccountData([
                new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$b" } }),
            ]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const tw = (vm as any).timelineWindow;
            let release!: () => void;
            vi.spyOn(tw, "load").mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
            // A reload of the live end that has not finished yet.
            const reload: Promise<void> = (vm as any).load({ kind: "live" });
            const scrollNow = vi.fn();

            vm.onJumpToReadMarker(scrollNow);

            // Not worked out from the window the load is about to replace.
            expect(scrollNow).not.toHaveBeenCalled();
            release();
            await reload;
            // Run once the load is done, through the anchor rather than the view's immediate
            // scroll, as the view has not drawn the rows that load published yet.
            expect(vm.getSnapshot().pendingAnchor).toEqual(expect.objectContaining({ targetKey: "read-marker" }));
            expect(scrollNow).not.toHaveBeenCalled();
        });
    });

    describe("jumping to a message asked for after opening", () => {
        it("highlights a loaded message and scrolls straight to it", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const scrollNow = vi.fn();

            vm.jumpToEvent("$a", scrollNow);

            expect(scrollNow).toHaveBeenCalledWith({ targetKey: "$a", align: "center" });
            expect(vm.getSnapshot().highlightedEventId).toBe("$a");
        });

        it("loads around a message that is not loaded, then highlights and centres it", async () => {
            seedTimeline([makeMessage("$y"), makeMessage("$z")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const tw = (vm as any).timelineWindow;
            const old = makeMessage("$old");
            let loaded = false;
            const load = vi.spyOn(tw, "load").mockImplementation(async () => {
                loaded = true;
            });
            vi.spyOn(tw, "paginate").mockResolvedValue(false);
            vi.spyOn(tw, "canPaginate").mockReturnValue(false);
            vi.spyOn(tw, "getEvents").mockImplementation(() =>
                loaded ? [old] : [makeMessage("$y"), makeMessage("$z")],
            );
            const scrollNow = vi.fn();

            vm.jumpToEvent("$old", scrollNow);

            await vi.waitFor(() =>
                expect(vm.getSnapshot().pendingAnchor).toEqual({ targetKey: "$old", align: "center" }),
            );
            expect(load).toHaveBeenCalledWith("$old", expect.any(Number));
            expect(vm.getSnapshot().highlightedEventId).toBe("$old");
            expect(scrollNow).not.toHaveBeenCalled();
        });

        it("drops the highlight without moving", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel("$a");
            vm.onAnchorReached();
            expect(vm.getSnapshot().highlightedEventId).toBe("$a");

            vm.clearHighlight();

            expect(vm.getSnapshot().highlightedEventId).toBeNull();
            expect(vm.getSnapshot().pendingAnchor).toBeNull();
        });
    });

    describe("jumping to the start of the room", () => {
        /** Give the room its create event, the first event in any room. */
        const addCreateEvent = (): MatrixEvent => {
            const create = new MatrixEvent({
                type: EventType.RoomCreate,
                state_key: "",
                event_id: "$create",
                room_id: ROOM_ID,
                sender: USER_ID,
                content: {},
            });
            room.currentState.setStateEvents([create]);
            return create;
        };

        it("scrolls straight there when the start is already loaded", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const scrollNow = vi.fn();

            vm.onJumpToStart(scrollNow);

            // Nothing older to fetch, so scroll to the first row now.
            expect(scrollNow).toHaveBeenCalledWith({ targetKey: vm.getSnapshot().items[0].key, align: "start" });
        });

        it("loads the room's first messages around its create event and anchors to the top", async () => {
            seedTimeline([makeMessage("$y"), makeMessage("$z")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const create = addCreateEvent();
            const first = makeMessage("$first");
            const tw = (vm as any).timelineWindow;
            let loadedStart = false;
            vi.spyOn(tw, "canPaginate").mockImplementation((...a: unknown[]) =>
                loadedStart ? a[0] === Direction.Forward : a[0] === Direction.Backward,
            );
            const load = vi.spyOn(tw, "load").mockImplementation(async () => {
                loadedStart = true;
            });
            vi.spyOn(tw, "paginate").mockResolvedValue(false);
            vi.spyOn(tw, "getEvents").mockImplementation(() =>
                loadedStart ? [create, first] : [makeMessage("$y"), makeMessage("$z")],
            );
            vi.mocked(client.getEventTimeline).mockResolvedValue(room.getLiveTimeline());
            const scrollNow = vi.fn();

            vm.onJumpToStart(scrollNow);

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("$first"));
            expect(load).toHaveBeenCalledWith("$create", expect.any(Number));
            const snapshot = vm.getSnapshot();
            const firstKey = snapshot.items.find((i) => i.kind !== "loading")!.key;
            expect(snapshot.pendingAnchor).toEqual({ targetKey: firstKey, align: "start" });
            expect(snapshot.atLiveEnd).toBe(false);
            expect(snapshot.highlightedEventId).toBeNull();
            // The loaded window was replaced, not scrolled within.
            expect(scrollNow).not.toHaveBeenCalled();
        });

        it("goes to the top of what is loaded when the server will not return the start", async () => {
            seedTimeline([makeMessage("$y"), makeMessage("$z")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            addCreateEvent();
            const tw = (vm as any).timelineWindow;
            vi.spyOn(tw, "canPaginate").mockImplementation((...a: unknown[]) => a[0] === Direction.Backward);
            const load = vi.spyOn(tw, "load");
            // As when the room's history visibility hides events from before we joined.
            vi.mocked(client.getEventTimeline).mockRejectedValue(new Error("M_FORBIDDEN"));
            const itemsBefore = vm.getSnapshot().items;

            vm.onJumpToStart(vi.fn());

            await vi.waitFor(() =>
                expect(vm.getSnapshot().pendingAnchor).toEqual({
                    targetKey: itemsBefore.find((i) => i.kind !== "loading")!.key,
                    align: "start",
                }),
            );
            expect(load).not.toHaveBeenCalled();
            expect(vm.getSnapshot().items).toBe(itemsBefore);
        });

        describe("when the reader asks for another jump before it lands", () => {
            /**
             * Stand in for the timeline window so a test can hold a load open. The window is
             * either at the live end (`$y`, `$z`) or at the start (`$create`, `$first`).
             */
            const fakeWindow = (vm: RoomTimelineViewModel, create: MatrixEvent) => {
                const tw = (vm as any).timelineWindow;
                const live = [makeMessage("$y"), makeMessage("$z")];
                const start = [create, makeMessage("$first")];
                let at: "live" | "start" = "live";
                let holdNextLoad: (() => void) | null = null;
                vi.spyOn(tw, "canPaginate").mockImplementation((...a: unknown[]) =>
                    at === "start" ? a[0] === Direction.Forward : a[0] === Direction.Backward,
                );
                vi.spyOn(tw, "paginate").mockResolvedValue(false);
                vi.spyOn(tw, "getEvents").mockImplementation(() => (at === "start" ? start : live));
                const load = vi.spyOn(tw, "load").mockImplementation(
                    (eventId: unknown) =>
                        new Promise<void>((resolve) => {
                            const finish = (): void => {
                                at = eventId ? "start" : "live";
                                resolve();
                            };
                            if (holdNextLoad === null) finish();
                            else holdNextLoad = finish;
                        }),
                );
                return {
                    load,
                    /** Hold the next load open until the returned function is called. */
                    holdNextLoad: (): (() => void) => {
                        holdNextLoad = () => {};
                        return () => {
                            const finish = holdNextLoad!;
                            holdNextLoad = null;
                            finish();
                        };
                    },
                };
            };

            it("drops the jump to the start if another jump comes while the server answers", async () => {
                seedTimeline([makeMessage("$y"), makeMessage("$z")]);
                const vm = await createStartedViewModel();
                vm.onAnchorReached();
                const { load } = fakeWindow(vm, addCreateEvent());
                let answer!: (timeline: EventTimeline) => void;
                vi.mocked(client.getEventTimeline).mockReturnValue(new Promise((resolve) => (answer = resolve)));
                const scrollNow = vi.fn();

                vm.onJumpToStart(vi.fn());
                // End, while the server has not answered yet: the live end is still loaded.
                vm.onJumpToLive(scrollNow);
                expect(scrollNow).toHaveBeenCalledWith(expect.objectContaining({ align: "end" }));
                answer(room.getLiveTimeline());
                await new Promise((resolve) => setTimeout(resolve));

                // The start is never loaded over the live end the reader went back to.
                expect(load).not.toHaveBeenCalled();
                expect(vm.getSnapshot().atLiveEnd).toBe(true);
                expect(vm.getSnapshot().pendingAnchor).toBeNull();
            });

            it("runs a jump asked for during a load once that load has finished", async () => {
                seedTimeline([makeMessage("$y"), makeMessage("$z")]);
                const vm = await createStartedViewModel();
                vm.onAnchorReached();
                const { load, holdNextLoad } = fakeWindow(vm, addCreateEvent());
                vi.mocked(client.getEventTimeline).mockResolvedValue(room.getLiveTimeline());
                const releaseStartLoad = holdNextLoad();
                const scrollNow = vi.fn();

                vm.onJumpToStart(vi.fn());
                await vi.waitFor(() => expect(load).toHaveBeenCalledWith("$create", expect.any(Number)));
                // End, while the window is being replaced with the start of the room.
                vm.onJumpToLive(scrollNow);
                releaseStartLoad();

                // The start load finishes, then End works from the messages it loaded:
                // the live end is no longer loaded, so it is loaded again and anchored to.
                await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
                expect(load).toHaveBeenLastCalledWith(undefined, expect.any(Number));
                await vi.waitFor(() =>
                    expect(vm.getSnapshot().pendingAnchor).toEqual({ targetKey: "$z", align: "end" }),
                );
                expect(vm.getSnapshot().atLiveEnd).toBe(true);
                // Never the view's immediate scroll: its rows were about to be replaced.
                expect(scrollNow).not.toHaveBeenCalled();
            });
        });
    });

    describe("read marker", () => {
        it("offers a jump when there are unread messages below the viewport", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);
            room.addAccountData([
                new MatrixEvent({
                    type: EventType.FullyRead,
                    room_id: ROOM_ID,
                    content: { event_id: "$a" },
                }),
            ]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();

            // Viewport sitting on the first row only, so the marker is below it.
            vm.onVisibleRangeChanged(0, 0);

            expect(vm.getSnapshot().canJumpToReadMarker).toBe("below");
        });

        it("scrolls straight to the marker when it is already loaded", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);
            room.addAccountData([
                new MatrixEvent({
                    type: EventType.FullyRead,
                    room_id: ROOM_ID,
                    content: { event_id: "$b" },
                }),
            ]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const scrollNow = vi.fn();

            vm.onJumpToReadMarker(scrollNow);

            expect(scrollNow).toHaveBeenCalledWith(expect.objectContaining({ targetKey: "read-marker" }));
        });

        it("offers a jump when the marker is older than the loaded messages", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            room.addAccountData([
                new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$gone" } }),
            ]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            // The marker is not among the loaded messages, and there is older history behind us.
            const tw = (vm as any).timelineWindow;
            vi.spyOn(tw, "canPaginate").mockImplementation((...a: unknown[]) => a[0] === Direction.Backward);

            vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

            expect(vm.getSnapshot().canJumpToReadMarker).toBe("above");
        });

        it("reloads the timeline when the marker is not loaded", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            room.addAccountData([
                new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$b" } }),
            ]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            // Marker exists but its row is not in the list, so it cannot simply be scrolled to.
            (vm as any).baseItems = [];
            (vm as any).republish("test");
            const scrollNow = vi.fn();

            vm.onJumpToReadMarker(scrollNow);

            // Falls back to fetching around the marker rather than scrolling nowhere.
            expect(scrollNow).not.toHaveBeenCalled();
        });

        it("reloads the timeline at a marker that is newer than the loaded messages", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            room.addAccountData([
                new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$later" } }),
            ]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            // The start of the room is loaded: nothing older to fetch, and the marker is further down.
            const tw = (vm as any).timelineWindow;
            vi.spyOn(tw, "canPaginate").mockImplementation((...a: unknown[]) => a[0] === Direction.Forward);
            const load = vi.spyOn(tw, "load").mockResolvedValue(undefined);
            vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);
            expect(vm.getSnapshot().canJumpToReadMarker).toBe("below");
            const scrollNow = vi.fn();

            vm.onJumpToReadMarker(scrollNow);

            expect(load).toHaveBeenCalledWith("$later", expect.any(Number));
            expect(scrollNow).not.toHaveBeenCalled();
        });

        describe("when the marker is not loaded and there is history on both sides", () => {
            /** A view model in the middle of the room, with the marker somewhere outside what is loaded. */
            const createViewModelInMidHistory = async (): Promise<RoomTimelineViewModel> => {
                seedTimeline([makeMessage("$a", { ts: 1000 }), makeMessage("$b", { ts: 2000 })]);
                room.addAccountData([
                    new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$marker" } }),
                ]);
                const vm = await createStartedViewModel();
                vm.onAnchorReached();
                vi.spyOn((vm as any).timelineWindow, "canPaginate").mockReturnValue(true);
                return vm;
            };

            it.each([
                { ts: 500, side: "above" },
                { ts: 3000, side: "below" },
            ])("fetches the marker's message to point the jump $side", async ({ ts, side }) => {
                vi.mocked(client.fetchRoomEvent).mockResolvedValue({ event_id: "$marker", origin_server_ts: ts });
                const vm = await createViewModelInMidHistory();

                vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

                // No jump is offered until we know which way it is.
                expect(vm.getSnapshot().canJumpToReadMarker).toBe(false);
                await vi.waitFor(() => expect(vm.getSnapshot().canJumpToReadMarker).toBe(side));
                expect(client.fetchRoomEvent).toHaveBeenCalledTimes(1);
                expect(client.fetchRoomEvent).toHaveBeenCalledWith(ROOM_ID, "$marker");
            });

            it("uses the marker's message without fetching it when the client already has it", async () => {
                const vm = await createViewModelInMidHistory();
                vi.spyOn(room, "findEventById").mockImplementation((id) =>
                    id === "$marker" ? makeMessage("$marker", { ts: 500 }) : undefined,
                );

                vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

                expect(vm.getSnapshot().canJumpToReadMarker).toBe("above");
                expect(client.fetchRoomEvent).not.toHaveBeenCalled();
            });

            it("offers no jump when the marker's message cannot be fetched", async () => {
                vi.mocked(client.fetchRoomEvent).mockRejectedValue(new Error("M_NOT_FOUND"));
                const vm = await createViewModelInMidHistory();

                vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

                await vi.waitFor(() => expect(client.fetchRoomEvent).toHaveBeenCalled());
                expect(vm.getSnapshot().canJumpToReadMarker).toBe(false);
            });
        });

        it("is not shown when only a reaction comes after it", async () => {
            const reaction = mkEvent({
                event: true,
                type: EventType.Reaction,
                room: ROOM_ID,
                user: OTHER_USER_ID,
                content: { "m.relates_to": { rel_type: RelationType.Annotation, event_id: "$b", key: "👍" } },
            });
            seedTimeline([makeMessage("$a"), makeMessage("$b"), reaction]);
            room.addAccountData([
                new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$b" } }),
            ]);

            const vm = await createStartedViewModel();

            // The reaction has no row, so the line would sit at the very bottom.
            expect(kinds(vm.getSnapshot().items)).not.toContain("read-marker");
        });

        it("is not shown when only our own messages come after it", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b", { user: client.getSafeUserId() })]);
            room.addAccountData([
                new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$a" } }),
            ]);

            const vm = await createStartedViewModel();

            expect(kinds(vm.getSnapshot().items)).not.toContain("read-marker");
        });

        it("is shown when someone else's message comes after it", async () => {
            seedTimeline([
                makeMessage("$a"),
                makeMessage("$b", { user: client.getSafeUserId() }),
                makeMessage("$c", { user: OTHER_USER_ID }),
            ]);
            room.addAccountData([
                new MatrixEvent({ type: EventType.FullyRead, room_id: ROOM_ID, content: { event_id: "$a" } }),
            ]);

            const vm = await createStartedViewModel();

            const items = vm.getSnapshot().items;
            expect(items[indexOfKey(items, "$a") + 1]?.kind).toBe("read-marker");
        });

        it("removes the marker when everything is marked as read", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            room.addAccountData([
                new MatrixEvent({
                    type: EventType.FullyRead,
                    room_id: ROOM_ID,
                    content: { event_id: "$a" },
                }),
            ]);
            const vm = await createStartedViewModel();
            expect(kinds(vm.getSnapshot().items)).toContain("read-marker");

            vm.onMarkAllAsRead();

            await vi.waitFor(() => expect(kinds(vm.getSnapshot().items)).not.toContain("read-marker"));
        });
    });

    describe("decryption", () => {
        it("holds back a message that has not decrypted yet", async () => {
            const { event } = makeEncryptedPending("$enc");
            seedTimeline([makeMessage("$a"), event]);

            const vm = await createStartedViewModel();

            expect(eventKeys(vm.getSnapshot().items)).not.toContain("$enc");
        });

        it("shows it once it decrypts, without needing a scroll or a new message", async () => {
            const { event, decrypt } = makeEncryptedPending("$enc");
            seedTimeline([makeMessage("$a"), event]);
            const vm = await createStartedViewModel();
            expect(eventKeys(vm.getSnapshot().items)).not.toContain("$enc");

            decrypt();

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("$enc"));
        });

        it("shows a message that failed to decrypt rather than hiding it", async () => {
            // A failure may never resolve, so hiding it would silently drop the message.
            const failed = makeMessage("$utd");
            vi.spyOn(failed, "getWireType").mockReturnValue(EventType.RoomMessageEncrypted);
            vi.spyOn(failed, "isEncrypted").mockReturnValue(true);
            vi.spyOn(failed, "isDecryptionFailure").mockReturnValue(true);
            seedTimeline([makeMessage("$a"), failed]);

            const vm = await createStartedViewModel();

            expect(eventKeys(vm.getSnapshot().items)).toContain("$utd");
        });

        it("ignores decryption of a message outside the loaded window", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            const before = vm.getSnapshot().items;

            const stranger = makeMessage("$elsewhere");
            client.emit(MatrixEventEvent.Decrypted, stranger);

            expect(vm.getSnapshot().items).toBe(before);
        });
    });

    describe("read receipts", () => {
        const flushReceiptDebounce = async (): Promise<void> => {
            await vi.waitFor(() => expect(client.sendReadReceipt).toHaveBeenCalled(), { timeout: 2000 });
        };

        it("sends a receipt for the bottommost visible message", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();

            vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

            await flushReceiptDebounce();
            const [receiptedEvent, receiptType] = vi.mocked(client.sendReadReceipt).mock.calls[0];
            expect(receiptedEvent?.getId()).toBe("$b");
            expect(receiptType).toBe(ReceiptType.Read);
        });

        it("sends a private receipt when the user has read receipts turned off", async () => {
            vi.mocked(SettingsStore).getValue.mockImplementation((key): any => {
                if (key === "sendReadReceipts") return false;
                if (key === "showHiddenEventsInTimeline") return false;
                return undefined;
            });
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();

            vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

            await flushReceiptDebounce();
            expect(client.sendReadReceipt).toHaveBeenCalledWith(expect.anything(), ReceiptType.ReadPrivate);
        });

        it("does not move the receipt backwards when the user scrolls up", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const items = vm.getSnapshot().items;

            vm.onVisibleRangeChanged(0, items.length - 1);
            await flushReceiptDebounce();
            const callsAfterBottom = vi.mocked(client.sendReadReceipt).mock.calls.length;

            // Scroll back up: the bottommost visible message is now an older one.
            vm.onVisibleRangeChanged(0, 0);
            await new Promise((r) => setTimeout(r, 700));

            expect(vi.mocked(client.sendReadReceipt).mock.calls.length).toBe(callsAfterBottom);
        });

        it("moves on to a later message that has an earlier timestamp", async () => {
            // Servers' clocks differ, so a message can arrive after one with a later timestamp.
            seedTimeline([makeMessage("$a", { ts: 2000 }), makeMessage("$b", { ts: 1000 })]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const items = vm.getSnapshot().items;
            vm.onVisibleRangeChanged(0, indexOfKey(items, "$a"));
            await flushReceiptDebounce();

            vm.onVisibleRangeChanged(0, indexOfKey(items, "$b"));

            await vi.waitFor(() => expect(client.sendReadReceipt).toHaveBeenCalledTimes(2), { timeout: 2000 });
            expect(vi.mocked(client.sendReadReceipt).mock.calls[1][0]?.getId()).toBe("$b");
        });

        it("sends a receipt still waiting when the room is left", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

            // Left straight away, before the receipt's timer runs out.
            vm.dispose();

            expect(client.sendReadReceipt).toHaveBeenCalledTimes(1);
            expect(vi.mocked(client.sendReadReceipt).mock.calls[0][0]?.getId()).toBe("$b");
        });
    });

    describe("dispose", () => {
        it("stops listening to the room", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            const before = room.listenerCount(RoomEvent.Timeline);
            const receiptListenersBefore = room.listenerCount(RoomEvent.Receipt);

            vm.dispose();

            expect(room.listenerCount(RoomEvent.Timeline)).toBeLessThan(before);
            expect(room.listenerCount(RoomEvent.Receipt)).toBeLessThan(receiptListenersBefore);
        });

        it("remembers where the reader got to, so the next visit resumes there", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b"), makeMessage("$c")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            vm.onAtBottomStateChange(false);
            vm.onVisibleRangeChanged(0, indexOfKey(vm.getSnapshot().items, "$b"));

            vm.dispose();

            expect(localStorage.getItem(`timeline_scroll_${ROOM_ID}`)).toBe("$b");
        });

        it("forgets the position when the reader was already at the bottom", async () => {
            localStorage.setItem(`timeline_scroll_${ROOM_ID}`, "$a");
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);
            vm.onAtBottomStateChange(true);

            vm.dispose();

            // Nothing saved means the next visit starts at the newest message.
            expect(localStorage.getItem(`timeline_scroll_${ROOM_ID}`)).toBeNull();
        });

        it("moves the unread marker to what the reader actually saw", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            vm.onVisibleRangeChanged(0, indexOfKey(vm.getSnapshot().items, "$b"));

            vm.dispose();

            expect(client.setRoomReadMarkers).toHaveBeenCalledWith(ROOM_ID, "$b");
        });

        it("leaves a saved position alone when nothing was ever visible", async () => {
            localStorage.setItem(`timeline_scroll_${ROOM_ID}`, "$a");
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();

            vm.dispose();

            expect(localStorage.getItem(`timeline_scroll_${ROOM_ID}`)).toBe("$a");
        });

        it("ignores late events that arrive after disposal", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            vm.dispose();
            const itemsAtDispose = vm.getSnapshot().items;

            const late = makeMessage("$late");
            room.getUnfilteredTimelineSet().addLiveEvent(late, { addToState: false });
            room.emit(RoomEvent.Timeline, late, room, false, false, {
                timeline: room.getLiveTimeline(),
                liveEvent: true,
            } as any);

            expect(vm.getSnapshot().items).toBe(itemsAtDispose);
        });
    });

    describe("messages being sent", () => {
        /** Put a message of ours into the room's pending list, as the SDK does when the composer sends. */
        const addPendingMessage = (id: string, opts: { ts?: number; relatesTo?: IEventRelation } = {}): MatrixEvent => {
            const txnId = `txn-${id}`;
            const event = mkMessage({
                room: ROOM_ID,
                user: USER_ID,
                msg: `message ${id}`,
                event: true,
                id,
                ts: opts.ts,
                relatesTo: opts.relatesTo,
            });
            event.setTxnId(txnId);
            event.setStatus(EventStatus.SENDING);
            room.addPendingEvent(event, txnId);
            return event;
        };

        /**
         * Deliver the server's copy of a pending message, as /sync would. The SDK matches it to
         * the pending message by transaction id, drops that from the pending list, moves it into
         * the timeline under its server id, and only then announces the local echo changed.
         */
        const receiveRemoteEcho = async (pending: MatrixEvent, serverId: string, ts?: number): Promise<void> => {
            const echo = makeMessage(serverId, { msg: pending.getContent().body, ts });
            echo.setUnsigned({ ...echo.getUnsigned(), transaction_id: pending.getTxnId() });
            await room.addLiveEvents([echo], { addToState: false });
        };

        /** Give any queued rebuild the chance to run. */
        const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

        const eventRow = (
            vm: RoomTimelineViewModel,
            key: string,
        ): Extract<TimelineItem, { kind: "event" }> | undefined =>
            vm
                .getSnapshot()
                .items.find((i): i is Extract<TimelineItem, { kind: "event" }> => i.kind === "event" && i.key === key);

        beforeEach(() => {
            // The messages being sent are ours, as they are in the app.
            vi.mocked(client.getSafeUserId).mockReturnValue(USER_ID);
        });

        it("shows a message as soon as it leaves the composer, after the confirmed ones", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            // Nothing arrives from the server here: the row has to come from the room's pending list.
            const timelineEvents = vi.fn();
            room.on(RoomEvent.Timeline, timelineEvents);

            const pending = addPendingMessage("~pending");

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "~pending"]));
            expect(timelineEvents).not.toHaveBeenCalled();
            expect(pending.status).toBe(EventStatus.SENDING);
            expect(eventRow(vm, "~pending")?.sendState).toBe("sending");
            expect(eventRow(vm, "$a")?.sendState).toBeUndefined();
            // The row carries the message itself, so the view need not look it up in the room.
            expect(eventRow(vm, "~pending")?.event).toBe(pending);
            // Our own message is not unread, and the newest messages are still the ones loaded.
            expect(vm.getSnapshot().numUnreadMessages).toBe(0);
            expect(vm.getSnapshot().atLiveEnd).toBe(true);
        });

        it("moves the 'Sent' tick onto a message being sent once the server accepts it", async () => {
            seedTimeline([makeMessage("$a", { user: USER_ID })]);
            const vm = await createStartedViewModel();
            expect(vm.getSnapshot().lastSuccessfulEventId).toBe("$a");

            // Still on its way: the tick stays on the message the server has.
            const pending = addPendingMessage("~pending");
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "~pending"]));
            expect(vm.getSnapshot().lastSuccessfulEventId).toBe("$a");

            // Accepted but not yet echoed: the message is still pending, under its server id, and takes the tick.
            room.updatePendingEvent(pending, EventStatus.SENT, "$real");
            await vi.waitFor(() => expect(vm.getSnapshot().lastSuccessfulEventId).toBe("$real"));
            expect(room.getPendingEvents()).toContain(pending);
            expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$real"]);
        });

        it("keeps a message being sent below one that arrives meanwhile, as the old timeline does", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            const pending = addPendingMessage("~pending");
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "~pending"]));

            // Someone else's message reaches the timeline while ours is still on its way.
            await room.addLiveEvents([makeMessage("$b", { user: OTHER_USER_ID })], { addToState: false });
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$b", "~pending"]));

            // Once the server has ours, it takes its place in the timeline's order.
            await receiveRemoteEcho(pending, "$real");
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$b", "$real"]));
        });

        it("recomputes a local echo's continuation when another sender's event lands above it", async () => {
            const sentAt = new Date("2026-03-01T10:00:00Z").getTime();
            seedTimeline([makeMessage("$a", { ts: sentAt })]);
            const vm = await createStartedViewModel();
            // Sent straight after our own $a, so at first it continues it.
            const pending = addPendingMessage("~pending", { ts: sentAt + 1000 });
            await vi.waitFor(() => expect(eventRow(vm, "~pending")?.continuation).toBe(true));

            // Someone else's message now sits between the two of ours. Drawn as a continuation,
            // ours would show no name under theirs, as if they had written it.
            await room.addLiveEvents([makeMessage("$b", { user: OTHER_USER_ID, ts: sentAt + 500 })], {
                addToState: false,
            });
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$b", "~pending"]));
            expect(eventRow(vm, "~pending")?.continuation).toBe(false);
            expect(eventRow(vm, "$b")?.lastInSection).toBe(true);

            // And it keeps our name once the server has it.
            await receiveRemoteEcho(pending, "$real", sentAt + 1000);
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$b", "$real"]));
            expect(eventRow(vm, "$real")?.continuation).toBe(false);
        });

        it("shows a message that was already pending when the room was opened", async () => {
            // Pending messages survive a reload (the SDK restores them from storage), so one can be
            // there before the first load has run; that load has to pick it up itself.
            seedTimeline([makeMessage("$a")]);
            addPendingMessage("~pending");

            const vm = await createStartedViewModel();

            expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "~pending"]);
        });

        it("does not mix a message being sent into old history", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            // The reader has scrolled back so far that the newest messages are no longer loaded.
            vi.spyOn((vm as any).timelineWindow, "canPaginate").mockImplementation(
                (...args: unknown[]) => args[0] === Direction.Forward,
            );

            addPendingMessage("~pending");
            await settle();

            expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a"]);
        });

        it("does not give a pending edit a row of its own", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();

            addPendingMessage("~edit", { relatesTo: { rel_type: RelationType.Replace, event_id: "$a" } });
            await settle();

            expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a"]);
        });

        it("does not show a thread reply being sent in the main timeline", async () => {
            vi.mocked(client.supportsThreads).mockReturnValue(true);
            seedTimeline([makeMessage("$root")]);
            const vm = await createStartedViewModel();

            addPendingMessage("~reply", { relatesTo: { rel_type: RelationType.Thread, event_id: "$root" } });
            addPendingMessage("~pending");

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("~pending"));
            expect(eventKeys(vm.getSnapshot().items)).toEqual(["$root", "~pending"]);
        });

        it("swaps the local id for the server's when the echo arrives, without the row ever going missing", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            const pending = addPendingMessage("~pending");
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("~pending"));

            const published: string[][] = [];
            vm.subscribe(() => published.push(eventKeys(vm.getSnapshot().items)));

            await receiveRemoteEcho(pending, "$real");

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$real"]));
            expect(room.getPendingEvents()).toEqual([]);
            expect(eventRow(vm, "$real")?.sendState).toBeUndefined();
            // The SDK turns our copy into the server's in place, so the row keeps the same object.
            expect(eventRow(vm, "$real")?.event).toBe(pending);
            // Every publish along the way kept exactly one row for the message: it never
            // disappeared, and it was never drawn twice under both ids.
            expect(published.length).toBeGreaterThanOrEqual(1);
            for (const keys of published) {
                expect(keys).toHaveLength(2);
                expect(keys[0]).toBe("$a");
                expect(["~pending", "$real"]).toContain(keys[1]);
            }
            // The echo of our own message does not count as an unread one.
            expect(vm.getSnapshot().numUnreadMessages).toBe(0);
        });

        it("folds a burst of state changes into one publish", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            const pending = addPendingMessage("~pending");
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("~pending"));
            const publishes = vi.fn();
            vm.subscribe(publishes);

            // Sending in an encrypted room walks the message through several states in quick
            // succession; the rows only need rebuilding once for all of them.
            room.updatePendingEvent(pending, EventStatus.ENCRYPTING);
            room.updatePendingEvent(pending, EventStatus.SENDING);
            expect(publishes).not.toHaveBeenCalled();
            await settle();

            expect(publishes).toHaveBeenCalledTimes(1);
            expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "~pending"]);
        });

        it("keeps the row's continuation decision when its id changes", async () => {
            const sentAt = new Date("2026-03-01T10:00:00Z").getTime();
            seedTimeline([makeMessage("$a", { ts: sentAt })]);
            const vm = await createStartedViewModel();
            // Sent straight after $a by the same person, so it is drawn as a continuation.
            const pending = addPendingMessage("~pending", { ts: sentAt + 1000 });
            await vi.waitFor(() => expect(eventRow(vm, "~pending")?.continuation).toBe(true));

            // The server stamps it well outside the continuation interval. Decided afresh, the row
            // would stop being a continuation and grow a header; the decision made for the local
            // id has to carry over instead.
            await receiveRemoteEcho(pending, "$real", sentAt + 10 * 60 * 1000);

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$real"]));
            expect(eventRow(vm, "$real")?.continuation).toBe(true);
        });

        it("never points the receipt or the saved position at a message still being sent", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            addPendingMessage("~pending");
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("~pending"));

            // The reader can see everything, including the row still being sent.
            vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

            await vi.waitFor(() => expect(client.sendReadReceipt).toHaveBeenCalled(), { timeout: 2000 });
            expect(vi.mocked(client.sendReadReceipt).mock.calls[0][0]?.getId()).toBe("$b");

            vm.onAtBottomStateChange(false);
            vm.dispose();
            expect(localStorage.getItem(`timeline_scroll_${ROOM_ID}`)).toBe("$b");
            expect(client.setRoomReadMarkers).toHaveBeenCalledWith(ROOM_ID, "$b");
        });

        it("moves the receipt and marker onto a message of ours once the server confirms it", async () => {
            seedTimeline([makeMessage("$a", { ts: 1000 })]);
            const vm = await createStartedViewModel();
            vm.onAnchorReached();
            const pending = addPendingMessage("~pending", { ts: 2000 });
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "~pending"]));
            // The reader can see both rows; the one still being sent is skipped.
            vm.onVisibleRangeChanged(0, vm.getSnapshot().items.length - 1);

            // The echo swaps the row's id without changing the number of rows, so the view has
            // nothing new to report: the view model has to notice on its own.
            await receiveRemoteEcho(pending, "$real", 2000);
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "$real"]));

            await vi.waitFor(
                () => expect(vi.mocked(client.sendReadReceipt).mock.calls.at(-1)?.[0]?.getId()).toBe("$real"),
                { timeout: 2000 },
            );
            vm.dispose();
            expect(client.setRoomReadMarkers).toHaveBeenCalledWith(ROOM_ID, "$real");
        });

        it("says how far a message being sent has got", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            const pending = addPendingMessage("~pending");
            await vi.waitFor(() => expect(eventRow(vm, "~pending")?.sendState).toBe("sending"));

            room.updatePendingEvent(pending, EventStatus.ENCRYPTING);
            await settle();
            expect(eventRow(vm, "~pending")?.sendState).toBe("encrypting");

            room.updatePendingEvent(pending, EventStatus.SENDING);
            await settle();
            expect(eventRow(vm, "~pending")?.sendState).toBe("sending");

            // The server has accepted it and given it an id, but /sync has not echoed it yet.
            room.updatePendingEvent(pending, EventStatus.SENT, "$real");
            await settle();
            expect(eventRow(vm, "$real")?.sendState).toBe("sent");
        });

        it("marks a delivered message as sending while our edit of it is", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();

            const edit = addPendingMessage("~edit", { relatesTo: { rel_type: RelationType.Replace, event_id: "$a" } });
            await vi.waitFor(() => expect(eventRow(vm, "$a")?.sendState).toBe("sending"));

            room.updatePendingEvent(edit, EventStatus.NOT_SENT);
            await settle();
            expect(eventRow(vm, "$a")?.sendState).toBe("failed");
        });

        it("keeps showing a message whose send failed, and drops one that is cancelled", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            const pending = addPendingMessage("~pending");
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("~pending"));

            // Failed: the row stays, so the reader can retry or cancel it.
            room.updatePendingEvent(pending, EventStatus.NOT_SENT);
            await settle();
            expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a", "~pending"]);
            expect(eventRow(vm, "~pending")?.sendState).toBe("failed");

            // Cancelled: the message leaves the pending list, so its row goes too.
            room.updatePendingEvent(pending, EventStatus.CANCELLED);
            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toEqual(["$a"]));
        });
    });

    describe("read receipts shown beside messages", () => {
        /** Record `userId` having read `eventId`, as a receipt arriving from sync would. */
        const receiveReceipt = (eventId: string, userId: string, ts: number): void => {
            room.addReceipt(
                new MatrixEvent({
                    type: EventType.Receipt,
                    content: { [eventId]: { [ReceiptType.Read]: { [userId]: { ts } } } },
                }),
            );
        };

        const usersOn = (vm: RoomTimelineViewModel, eventId: string): string[] | undefined =>
            vm
                .getSnapshot()
                .readReceiptsByEvent.get(eventId)
                ?.map((r) => r.userId);

        beforeEach(() => {
            vi.mocked(client.getSafeUserId).mockReturnValue(USER_ID);
        });

        it("draws another user's receipt beside the message they read", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();

            receiveReceipt("$a", OTHER_USER_ID, 1000);

            expect(usersOn(vm, "$a")).toEqual([OTHER_USER_ID]);
            expect(usersOn(vm, "$b")).toEqual([]);
        });

        it("leaves out the reader's own receipt", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();

            receiveReceipt("$a", USER_ID, 1000);

            expect(usersOn(vm, "$a")).toEqual([]);
        });

        it("draws a receipt for a hidden event beside the last shown message before it", async () => {
            // A reaction gets no row of its own; a receipt pointing at it belongs with the message above.
            const reaction = new MatrixEvent({
                type: EventType.Reaction,
                room_id: ROOM_ID,
                sender: OTHER_USER_ID,
                event_id: "$react",
                origin_server_ts: 3,
                content: { "m.relates_to": { rel_type: "m.annotation", event_id: "$a", key: "👍" } },
            });
            seedTimeline([makeMessage("$a"), reaction, makeMessage("$b")]);
            const vm = await createStartedViewModel();

            receiveReceipt("$react", OTHER_USER_ID, 1000);

            expect(usersOn(vm, "$a")).toEqual([OTHER_USER_ID]);
        });

        it("orders a message's receipts newest first", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();

            receiveReceipt("$a", "@earlier:example.org", 1000);
            receiveReceipt("$a", "@later:example.org", 2000);

            expect(usersOn(vm, "$a")).toEqual(["@later:example.org", "@earlier:example.org"]);
        });

        it("keeps a user's receipt where it was when it moves onto a message that is not loaded", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            receiveReceipt("$b", OTHER_USER_ID, 1000);
            expect(usersOn(vm, "$b")).toEqual([OTHER_USER_ID]);

            receiveReceipt("$somewhere-else", OTHER_USER_ID, 2000);

            expect(usersOn(vm, "$b")).toEqual([OTHER_USER_ID]);
        });

        it("keeps the published receipts when a receipt changes nothing drawn", async () => {
            seedTimeline([makeMessage("$a"), makeMessage("$b")]);
            const vm = await createStartedViewModel();
            receiveReceipt("$a", OTHER_USER_ID, 1000);
            const published = vm.getSnapshot().readReceiptsByEvent;

            // Our own receipt is never drawn, so the rows have nothing to redraw.
            receiveReceipt("$b", USER_ID, 2000);
            expect(vm.getSnapshot().readReceiptsByEvent).toBe(published);

            // Someone else reading $b changes only $b's receipts; $a keeps its list.
            receiveReceipt("$b", "@carol:example.org", 3000);
            expect(vm.getSnapshot().readReceiptsByEvent).not.toBe(published);
            expect(vm.getSnapshot().readReceiptsByEvent.get("$a")).toBe(published.get("$a"));
        });

        it("picks up a reader's profile once their membership loads", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = await createStartedViewModel();
            receiveReceipt("$a", OTHER_USER_ID, 1000);
            expect(vm.getSnapshot().readReceiptsByEvent.get("$a")?.[0].roomMember).toBeNull();

            // Lazy-loaded members arrive after the room has opened.
            room.currentState.setStateEvents([
                mkMembership({
                    room: ROOM_ID,
                    mship: KnownMembership.Join,
                    user: OTHER_USER_ID,
                    name: "Bob",
                    event: true,
                }),
            ]);
            client.emit(RoomStateEvent.Update, room.currentState);

            expect(vm.getSnapshot().readReceiptsByEvent.get("$a")?.[0].roomMember?.name).toBe("Bob");
        });

        it("draws nothing while receipts are turned off, and everything once they are turned back on", async () => {
            seedTimeline([makeMessage("$a")]);
            const vm = new RoomTimelineViewModel({ client, room, showReadReceipts: false });
            vms.push(vm);
            vm.start();
            await vi.waitFor(() => expect(vm.getSnapshot().items.length).toBeGreaterThan(0));

            receiveReceipt("$a", OTHER_USER_ID, 1000);
            expect(vm.getSnapshot().readReceiptsByEvent.size).toBe(0);

            vm.setShowReadReceipts(true);
            expect(usersOn(vm, "$a")).toEqual([OTHER_USER_ID]);
        });
    });

    describe('the "Sent" tick', () => {
        beforeEach(() => {
            vi.mocked(client.getSafeUserId).mockReturnValue(USER_ID);
        });

        it("goes on the newest message of ours once it has reached the server", async () => {
            seedTimeline([makeMessage("$a", { user: OTHER_USER_ID }), makeMessage("$b", { user: USER_ID })]);

            const vm = await createStartedViewModel();

            expect(vm.getSnapshot().lastSuccessfulEventId).toBe("$b");
        });

        it("comes off our message once someone else's arrives below it", async () => {
            seedTimeline([makeMessage("$a", { user: USER_ID })]);
            const vm = await createStartedViewModel();
            expect(vm.getSnapshot().lastSuccessfulEventId).toBe("$a");

            const reply = makeMessage("$b", { user: OTHER_USER_ID });
            room.getUnfilteredTimelineSet().addLiveEvent(reply, { addToState: false });
            room.emit(RoomEvent.Timeline, reply, room, false, false, {
                timeline: room.getLiveTimeline(),
                liveEvent: true,
            } as any);

            await vi.waitFor(() => expect(eventKeys(vm.getSnapshot().items)).toContain("$b"));
            expect(vm.getSnapshot().lastSuccessfulEventId).toBeNull();
        });

        it("is not shown when someone else's message is newer than ours", async () => {
            seedTimeline([makeMessage("$a", { user: USER_ID }), makeMessage("$b", { user: OTHER_USER_ID })]);

            const vm = await createStartedViewModel();

            expect(vm.getSnapshot().lastSuccessfulEventId).toBeNull();
        });
    });
});
