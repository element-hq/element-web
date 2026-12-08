/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The events emitted by {@link RoomListStoreV3}.
 *
 * Kept apart from the store so that modules can listen for them without importing the store, whose dependencies
 * would otherwise form an import cycle with the module API.
 */
export enum RoomListStoreV3Event {
    // The event/channel which is called when the room lists have been changed.
    ListsUpdate = "lists_update",
    // The event which is called when the room list is loaded.
    ListsLoaded = "lists_loaded",
    /** Fired when a new section is created in the room list. */
    SectionCreated = "section_created",
    /** Fired when a room's tags change. */
    RoomTagged = "room_tagged",
}
