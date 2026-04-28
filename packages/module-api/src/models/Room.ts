/*
 * Copyright 2026 Element Creations Ltd.
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type Watchable } from "../api/watchable";
import { type RoomStateEvent } from "./RoomStateEvent";
import type { MatrixEvent } from "./event";

/**
 * Represents a room from element-web.
 * @public
 */
export interface Room {
    /**
     * Id of this room.
     */
    id: string;
    /**
     * {@link Watchable} holding the name for this room.
     */
    name: Watchable<string>;
    /**
     * {@link Watchable} holding whether this room is encrypted.
     * The value is only kept up to date while it is being watched.
     * The value is `undefined` until the encryption status has been determined.
     */
    isEncrypted: Watchable<boolean | undefined>;
    /**
     * Get the current state events of one type in this joined room.
     * Snapshots are detached mutable copies and are refreshed while watched.
     * @param eventType - The Matrix event type to read.
     * @alpha
     */
    getStateEvents(eventType: string): Watchable<RoomStateEvent[]>;
    /**
     * Get the timestamp of the last message in this room.
     * @returns last active timestamp
     */
    getLastActiveTimestamp: () => number;
    /**
     * Get a state event from the room's current state.
     * @param eventType - The type of state event to retrieve.
     * @param stateKey - The state key to look up. Defaults to the empty string.
     * @returns The state event, or null if not found.
     */
    getStateEvent: (eventType: string, stateKey?: string) => Watchable<MatrixEvent | null>;
    /**
     * Whether this room has an `m.room.encryption` state event, evaluated synchronously.
     * Unlike {@link Room.isEncrypted} this does not need to be watched and is never `undefined`.
     */
    hasEncryptionStateEvent: () => boolean;
    /**
     * Find an event in the room's timeline by its event ID.
     * @param eventId - The event ID to search for.
     * @returns The event if found, or null.
     */
    findEventById(eventId: string): MatrixEvent | null;
}
