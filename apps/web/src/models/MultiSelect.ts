/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixEvent, MatrixEventEvent, TypedEventEmitter } from "matrix-js-sdk/src/matrix";

import { isSelectableForMultiForward } from "../events/forward/isSelectableForMultiForward";

/** The action a selection is for. */
export enum MultiSelectAction {
    Forward = "forward",
}

/** The most events that can be selected at once. */
export const MULTI_SELECT_EVENT_LIMIT = 10;

/** Events emitted by {@link MultiSelect}. */
export enum MultiSelectEvent {
    /**
     * The selected events changed: one was selected, deselected or deleted. Meant for the few components that show the
     * whole selection, such as the selection bar. Not emitted when the selection starts or stops.
     */
    Update = "multi_select_update",
    /** The selection stopped. Emitted once; the instance is finished afterwards. */
    Stopped = "multi_select_stopped",
    /**
     * An event wasn't selected because {@link MULTI_SELECT_EVENT_LIMIT} events already are.
     * Can be used to show a toast when this happens.
     */
    LimitReached = "multi_select_limit_reached",
}

type MultiSelectEventHandlerMap = {
    [MultiSelectEvent.Update]: () => void;
    [MultiSelectEvent.Stopped]: () => void;
    [MultiSelectEvent.LimitReached]: () => void;
};

/**
 * Comparator that decides how the selected events are sorted.
 * Sorting is necessary because events can be selected in any order by the user.
 */
type EventComparator = (a: MatrixEvent, b: MatrixEvent) => number;

/** What the owner passes to {@link MultiSelect.start}. */
export interface MultiSelectStartOptions {
    /** The action the selection is for. */
    action: MultiSelectAction;
    /** The comparator used for sorting the selected events. {@link MultiSelect.getEvents} sorts with it. */
    compareEvents: EventComparator;
    /** The event from which the selection is initiated. It starts selected. */
    initialEvent: MatrixEvent;
}

/** Called with whether the watched event is now selected. */
type WatcherCallback = (selected: boolean) => void;

/**
 * One selection in one timeline: the action it is for and which events are selected.
 *
 * An instance lives for a single selection. A timeline owner (`RoomView`'s `MessagePanel`, `ThreadView`,
 * `TimelineCard`) gets an instance from {@link MultiSelect.create} when the user starts selecting, calls
 * {@link start} on it, and provides it to its tiles and selection bar through context. When the selection stops, the
 * owner hears {@link MultiSelectEvent.Stopped} and drops the instance. It can't be started again.
 *
 * Only one timeline can be selecting at a time: {@link MultiSelect.create} stops the current selection first.
 *
 * Tiles use {@link watchEvent} to hear about their own event only, so a toggle re-renders one tile.
 *
 * A selected event that gets redacted is deselected.
 */
export class MultiSelect extends TypedEventEmitter<MultiSelectEvent, MultiSelectEventHandlerMap> {
    /** The instance created last, which may have stopped since. Null before the first one. */
    private static current: MultiSelect | null = null;

    /** What the current selection was started with, or null when not selecting. */
    private options: MultiSelectStartOptions | null = null;
    /** Selected events by event ID. Empty when not selecting. */
    private readonly selection = new Map<string, MatrixEvent>();
    private readonly watchers = new Map<string, Set<WatcherCallback>>();
    private started = false;

    /**
     * Create an instance for a new selection, stopping the current selection first, whichever timeline it's in. Call
     * this only when the user starts selecting, and start the instance straight away with {@link start}.
     *
     * @returns An instance that isn't selecting yet. Once stopped it can't be started again: create another.
     */
    public static create(): MultiSelect {
        MultiSelect.current?.stop();
        MultiSelect.current = new MultiSelect();
        return MultiSelect.current;
    }

    /** Use {@link MultiSelect.create}, so only one selection runs at a time. */
    private constructor() {
        super();
    }

    /**
     * Start selecting, with the starting event selected. Called once, right after {@link MultiSelect.create}, which
     * has already stopped any other selection.
     *
     * @param options - The selection's action, ordering and starting event.
     * @throws If the instance was already started: each selection needs a new instance from
     *     {@link MultiSelect.create}.
     */
    public start(options: MultiSelectStartOptions): void {
        if (this.started) throw new Error("A MultiSelect can only be started once");
        this.started = true;

        this.options = options;
        // The entry point only starts selection on eligible events, so this normally succeeds. If it doesn't, the
        // selection still starts with nothing selected, which the spec allows.
        // No update is emitted: the owner subscribes after starting, and reads the starting state directly.
        this.addToSelection(options.initialEvent);
    }

    /**
     * Stop selecting. This ends the instance: it can't be started again. Listeners and watchers hear the stop, then
     * are dropped. Does nothing and emits nothing when not selecting.
     */
    public stop(): void {
        if (!this.clearSelection()) return;
        this.emit(MultiSelectEvent.Stopped);
        // A stopped instance can't be started again, so it has nothing more to tell anyone.
        this.removeAllListeners();
        this.watchers.clear();
    }

    /** Whether this timeline is selecting. */
    public get isActive(): boolean {
        return this.options !== null;
    }

    /** The action being selected for, or null when not selecting. */
    public get currentAction(): MultiSelectAction | null {
        return this.options?.action ?? null;
    }

    /** The ID of the event the selection started from, or undefined when not selecting. */
    public get initialEventId(): string | undefined {
        return this.options?.initialEvent.getId();
    }

    /** How many events are selected. */
    public get count(): number {
        return this.selection.size;
    }

    /**
     * Whether an event is selected.
     * @param eventId - The event's ID.
     */
    public isSelected(eventId: string): boolean {
        return this.selection.has(eventId);
    }

    /**
     * Whether an event can be selected for the current action, ignoring the limit. False when not selecting.
     * @param event - The event.
     */
    public isSelectable(event: MatrixEvent): boolean {
        switch (this.options?.action) {
            case MultiSelectAction.Forward:
                return isSelectableForMultiForward(event);
            case undefined:
                return false;
        }
    }

    /**
     * Select an event. Used to extend the selection (Shift+arrow) and for range selection.
     *
     * Emits {@link MultiSelectEvent.LimitReached} if it's refused because of the limit.
     *
     * @param event - The event.
     * @returns True if the event is selected afterwards, including when it already was. False if not selecting, the
     *     event can't be selected, or the limit is reached.
     */
    public select(event: MatrixEvent): boolean {
        if (!this.isActive) return false;
        const eventId = event.getId();
        if (eventId && this.selection.has(eventId)) return true;
        if (!this.addToSelection(event)) return false;
        this.emit(MultiSelectEvent.Update);
        return true;
    }

    /**
     * Deselect an event. Deselecting the last one keeps the selection going.
     * @param eventId - The event's ID.
     * @returns True if the event was selected.
     */
    public unselect(eventId: string): boolean {
        if (!this.removeFromSelection(eventId)) return false;
        this.notifyWatchers(eventId, false);
        this.emit(MultiSelectEvent.Update);
        return true;
    }

    /**
     * Select an event if it isn't selected, otherwise deselect it. Used when selection is made through clicks and Space key.
     * @param event - The event.
     */
    public toggle(event: MatrixEvent): void {
        const eventId = event.getId();
        if (eventId && this.unselect(eventId)) return;
        this.select(event);
    }

    /** The selected events, in the owner's order (its `compareEvents`) rather than the order they were selected. */
    public getEvents(): MatrixEvent[] {
        if (!this.options) return [];
        return [...this.selection.values()].sort(this.options.compareEvents);
    }

    /**
     * Listen for one event being selected or deselected, including when the selection stops.
     * @param eventId - The event's ID.
     * @param watcher - Called with whether the event is now selected.
     * @returns A function that stops listening.
     */
    public watchEvent(eventId: string, watcher: WatcherCallback): () => void {
        let watchersForEvent = this.watchers.get(eventId);
        if (!watchersForEvent) {
            watchersForEvent = new Set();
            this.watchers.set(eventId, watchersForEvent);
        }
        watchersForEvent.add(watcher);

        return () => {
            watchersForEvent.delete(watcher);
            if (watchersForEvent.size === 0 && this.watchers.get(eventId) === watchersForEvent) {
                this.watchers.delete(eventId);
            }
        };
    }

    /** Add an event that isn't selected yet. Returns false if it can't be selected or the limit is reached. */
    private addToSelection(event: MatrixEvent): boolean {
        const eventId = event.getId();
        if (!eventId || !this.isSelectable(event)) return false;
        if (this.selection.size >= MULTI_SELECT_EVENT_LIMIT) {
            this.emit(MultiSelectEvent.LimitReached);
            return false;
        }

        this.selection.set(eventId, event);
        // The event emits this both when it's deleted locally and when the server's deletion arrives.
        event.on(MatrixEventEvent.BeforeRedaction, this.onBeforeRedaction);
        this.notifyWatchers(eventId, true);
        return true;
    }

    /** Remove an event from the selection and stop listening for its deletion. Returns false if it wasn't selected. */
    private removeFromSelection(eventId: string): boolean {
        const event = this.selection.get(eventId);
        if (!event) return false;
        event.off(MatrixEventEvent.BeforeRedaction, this.onBeforeRedaction);
        this.selection.delete(eventId);
        return true;
    }

    /** Deselect a selected event that is being deleted. */
    private readonly onBeforeRedaction = (event: MatrixEvent): void => {
        const eventId = event.getId();
        if (eventId) this.unselect(eventId);
    };

    /** Drop the selection and tell the selected events' watchers. Returns false if there was nothing to drop. */
    private clearSelection(): boolean {
        if (!this.options) return false;
        this.options = null;
        // Empty the selection before telling watchers, so watchers that read it see it already empty.
        const eventIds = [...this.selection.keys()];
        for (const eventId of eventIds) {
            this.removeFromSelection(eventId);
        }
        for (const eventId of eventIds) {
            this.notifyWatchers(eventId, false);
        }
        return true;
    }

    private notifyWatchers(eventId: string, selected: boolean): void {
        for (const watcher of this.watchers.get(eventId) ?? []) {
            watcher(selected);
        }
    }
}
