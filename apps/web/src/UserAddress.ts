/*
Copyright 2024 New Vector Ltd.
Copyright 2017-2021 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

const emailRegex = /^\S+@\S+\.\S+$/;
const mxUserIdRegex = /^@\S+:\S+$/;
const mxRoomIdRegex = /^!\S+:\S+$/;

/**
 * A user ID as the Matrix spec allows it: printable ASCII other than ":" in the localpart (including the historical
 * characters), then a server name which is a DNS name or IP address with an optional port.
 * See https://spec.matrix.org/v1.17/appendices/#user-identifiers
 * and https://spec.matrix.org/v1.17/appendices/#server-name
 */
const strictUserIdRegex = /^@[\x21-\x39\x3B-\x7E]+:(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]{1,5})?$/;
/** The longest user ID the Matrix spec allows, in bytes. */
const MAX_USER_ID_LENGTH = 255;

export enum AddressType {
    Email = "email",
    MatrixUserId = "mx-user-id",
    MatrixRoomId = "mx-room-id",
}

export function getAddressType(inputText: string): AddressType | null {
    if (emailRegex.test(inputText)) {
        return AddressType.Email;
    } else if (mxUserIdRegex.test(inputText)) {
        return AddressType.MatrixUserId;
    } else if (mxRoomIdRegex.test(inputText)) {
        return AddressType.MatrixRoomId;
    } else {
        return null;
    }
}

/**
 * Checks that a value is a well-formed Matrix user ID, unlike {@link getAddressType} which accepts anything shaped
 * like one. Use it on user IDs from untrusted sources before showing them to the user: it rejects non-strings,
 * IDs longer than the spec allows, and any character outside printable ASCII, such as control or bidirectional
 * override characters.
 * @param value - the value to check
 * @returns whether the value is a well-formed user ID
 */
export function isValidUserId(value: unknown): value is string {
    // The regex only allows ASCII, so the length in characters is the length in bytes
    return typeof value === "string" && value.length <= MAX_USER_ID_LENGTH && strictUserIdRegex.test(value);
}
