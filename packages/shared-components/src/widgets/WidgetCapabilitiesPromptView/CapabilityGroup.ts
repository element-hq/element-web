/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Broad areas a widget capability falls into, used to group capabilities when asking the user to approve them.
 * When two groups are equally risky, the one declared first is shown first.
 */
export enum CapabilityGroup {
    RoomSettings = "room_settings",
    People = "people",
    Messages = "messages",
    Calls = "calls",
    General = "general",
    /** Capabilities whose risk can't be determined. */
    Other = "other",
    /** Timeline capabilities, which extend the other capabilities to more rooms. */
    Rooms = "rooms",
}
