/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { HistoryVisibility, type Room } from "matrix-js-sdk/src/matrix";

/**
 * Whether inviting someone to a room shares its history with them, going by the room's current history visibility.
 * This matches the check `MatrixClient.invite()` makes, including sharing history when the room is not known.
 *
 * @param room - The room the invite is for, as returned by `MatrixClient.getRoom()`.
 */
export function inviteSharesHistory(room: Room | null | undefined): boolean {
    const visibility = room?.getHistoryVisibility() ?? HistoryVisibility.Shared;
    return ![HistoryVisibility.Invited, HistoryVisibility.Joined].includes(visibility);
}
