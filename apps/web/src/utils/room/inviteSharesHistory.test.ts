/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { HistoryVisibility, type Room } from "matrix-js-sdk/src/matrix";

import { inviteSharesHistory } from "./inviteSharesHistory";

describe("inviteSharesHistory", () => {
    it.each([
        [HistoryVisibility.WorldReadable, true],
        [HistoryVisibility.Shared, true],
        [HistoryVisibility.Invited, false],
        [HistoryVisibility.Joined, false],
    ])("returns the right value when the history visibility is %s", (visibility, expected) => {
        const room = { getHistoryVisibility: () => visibility } as unknown as Room;
        expect(inviteSharesHistory(room)).toBe(expected);
    });

    it.each([null, undefined])("shares history when the room is %s, as the SDK does", (room) => {
        expect(inviteSharesHistory(room)).toBe(true);
    });
});
