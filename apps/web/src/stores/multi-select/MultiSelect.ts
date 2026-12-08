/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixEvent, TypedEventEmitter } from "matrix-js-sdk/src/matrix";

import { isSelectableForMultiForward } from "../../events/forward/isSelectableForMultiForward";

/** The action a selection is for. */
export enum MultiSelectAction {
    Forward = "forward",
}

/** The most events that can be selected at once. */
export const MULTI_SELECT_EVENT_LIMIT = 10;

/** Events emitted by {@link MultiSelect}. */
export enum MultiSelectEvent {
    /**
     * Something changed: selection started or stopped, or an event was selected or deselected. Meant for the few
     * components that show the whole selection, such as the timeline and the selection bar.
     */
    Update = "multi_select_update",
    /**
     * An event wasn't selected because {@link MULTI_SELECT_EVENT_LIMIT} events already are.
     * Can be used to show a toast when this happens.
     */
    LimitReached = "multi_select_limit_reached",
}

type MultiSelectEventHandlerMap = {
    [MultiSelectEvent.Update]: () => void;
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

/** Hooks the `MultiSelectInstanceStore` gives each instance it creates. */
export interface MultiSelectHooks {
    /** Called when this instance is about to start a selection, so the store can stop every other instance. */
    onStarting(instance: MultiSelect): void;
    /** Called once when this instance is disposed, so the store can forget it. */
    onDisposed(instance: MultiSelect): void;
}

/** Called with whether the watched event is now selected. */
type WatcherCallback = (selected: boolean) => void;

/**
 * The selection state of one timeline: whether it is selecting, for which action, and which events are selected.
 *
 * Each timeline owner (`RoomView`'s `MessagePanel`, `ThreadView`, `TimelineCard`) gets its own instance from
 * `MultiSelectInstanceStore.create()` when it mounts, provides it to its tiles and selection bar through context, and
 * calls {@link dispose} when it unmounts. The owner is in selection mode exactly when its instance {@link isActive}.
 *
 * Only one timeline can be selecting at a time. Starting a selection here tells the store, which stops every other
 * instance; their owners hear their own {@link MultiSelectEvent.Update} and leave selection mode.
 *
 * Tiles use {@link watchEvent} to hear about their own event only, so a toggle re-renders one tile.
 */
export class MultiSelect extends TypedEventEmitter<MultiSelectEvent, MultiSelectEventHandlerMap> {
    /** What the current selection was started with, or null when not selecting. */
    private options: MultiSelectStartOptions | null = null;
    /** Selected events by event ID. Empty when not selecting. */
    private readonly selection = new Map<string, MatrixEvent>();
    private readonly watchers = new Map<string, Set<WatcherCallback>>();
    private disposed = false;

    /**
     * Use `MultiSelectInstanceStore.create()` rather than constructing directly, so only one timeline selects at once.
     * @param hooks - How the instance tells its store it is starting or disposed.
     */
    public constructor(private readonly hooks: MultiSelectHooks) {
        super();
    }

    /**
     * Start selecting, with the starting event selected. Stops every other instance, and replaces this instance's
     * own selection if it was already selecting.
     *
     * @param options - The selection's action, ordering and starting event.
     * @throws If the instance has been disposed.
     */
    public start(options: MultiSelectStartOptions): void {
        if (this.disposed) throw new Error("Cannot start a disposed MultiSelect");

        this.hooks.onStarting(this);
        this.clearSelection();

        this.options = options;
        // The entry point only starts selection on eligible events, so this normally succeeds. If it doesn't, the
        // selection still starts with nothing selected, which the spec allows.
        this.addToSelection(options.initialEvent);
        this.emit(MultiSelectEvent.Update);
    }

    /** Stop selecting. Does nothing and emits nothing when not selecting. */
    public stop(): void {
        if (!this.clearSelection()) return;
        this.emit(MultiSelectEvent.Update);
    }

    /**
     * Stop selecting, leave the store and drop all listeners. Should be called when the owner unmounts.
     *
     * Listeners and watchers are dropped before the selection is cleared, so nothing is told about it: the owner and
     * its tiles are unmounting, and an update now would re-render components that are going away.
     */
    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.removeAllListeners();
        this.watchers.clear();
        this.clearSelection();
        this.hooks.onDisposed(this);
    }

    /** Whether this timeline is selecting. */
    public get isActive(): boolean {
        return this.options !== null;
    }

    /** The action being selected for, or null when not selecting. */
    public get currentAction(): MultiSelectAction | null {
        return this.options?.action ?? null;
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
        if (!this.selection.delete(eventId)) return false;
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

    /**
     * Deselect an event that was deleted. Called by the store, which listens for deletions once for all instances.
     * @param eventId - The deleted event's ID.
     */
    public onEventDeleted(eventId: string): void {
        this.unselect(eventId);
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
        this.notifyWatchers(eventId, true);
        return true;
    }

    /** Drop the selection and tell the selected events' watchers. Returns false if there was nothing to drop. */
    private clearSelection(): boolean {
        if (!this.options) return false;
        this.options = null;
        // Copy the IDs first so watchers that read the selection see it already empty.
        const eventIds = [...this.selection.keys()];
        this.selection.clear();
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
