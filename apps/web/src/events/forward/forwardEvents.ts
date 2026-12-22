/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixClient, type MatrixEvent, type TimelineEvents } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { transformEvent } from "./transformEvent";

/**
 * Forward events to rooms, as new messages from the user.
 *
 * Every send starts at once, so each room shows all the forwarded messages as pending straight away. The client's send
 * queue keeps them in the order given within each room, encrypted rooms included. That queue only covers messages and
 * events that relate to another event, so a sticker can land out of order. If a message fails to send, the client
 * marks it and the ones queued after it in that room as failed, and the user can resend them from there.
 *
 * Nothing here depends on the UI that started the forward, so it carries on after that UI is gone.
 *
 * @param cli - The client to send with.
 * @param events - The events to forward, in the order they should show.
 * @param roomIds - The rooms to forward them to.
 * @returns A promise that resolves once every event has been sent or has failed.
 */
export async function forwardEvents(cli: MatrixClient, events: MatrixEvent[], roomIds: string[]): Promise<void> {
    const messages = events.map((event) => transformEvent(event, cli));

    await Promise.all(
        roomIds.flatMap((roomId) =>
            messages.map(({ type, content }) =>
                cli
                    .sendEvent(
                        roomId,
                        type as keyof TimelineEvents,
                        // A copy for each room, so that one send can't change what another room gets.
                        { ...content } as TimelineEvents[keyof TimelineEvents],
                    )
                    .catch((e) => logger.warn(`Failed to forward an event to ${roomId}`, e)),
            ),
        ),
    );
}
