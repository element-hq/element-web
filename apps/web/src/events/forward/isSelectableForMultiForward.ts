/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { EventType, MsgType, type MatrixEvent } from "matrix-js-sdk/src/matrix";

import { GALLERY_MSGTYPE, UNSTABLE_GALLERY_MSGTYPE } from "../../utils/media/galleryEvents";

/**
 * Message types that can be selected for a multi-message forward.
 */
const SELECTABLE_MSGTYPES: ReadonlySet<string> = new Set<string>([
    MsgType.Text,
    MsgType.Emote,
    MsgType.Notice,
    MsgType.Image,
    MsgType.Video,
    MsgType.Audio,
    MsgType.File,
    MsgType.Location,
    GALLERY_MSGTYPE,
    UNSTABLE_GALLERY_MSGTYPE,
]);

/**
 * Whether a message can be selected in multi-select forward mode.
 *
 * This is deliberately narrower than {@link getForwardableEvent}: stickers and live location can still be forwarded
 * one at a time from today's dialog, but they can't be part of a multi-select forward. Polls, call events, room
 * events, deleted messages, messages that couldn't be decrypted and messages still sending or failed to send are
 * excluded too.
 *
 * @param event - The message to check.
 * @returns True if the message can be selected.
 */
export function isSelectableForMultiForward(event: MatrixEvent): boolean {
    // A non-null status means the message is still sending, queued, or failed to send.
    if (event.status !== null) return false;
    if (event.isState() || event.isRedacted() || event.isDecryptionFailure()) return false;
    // Messages still waiting to be decrypted report m.room.encrypted here, so they are excluded as well.
    if (event.getType() !== EventType.RoomMessage) return false;

    const msgtype = event.getContent().msgtype;
    return typeof msgtype === "string" && SELECTABLE_MSGTYPES.has(msgtype);
}
