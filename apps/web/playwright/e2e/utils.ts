/*
Copyright 2024 New Vector Ltd.
Copyright 2023 Mikhail Aheichyk
Copyright 2023 Nordeck IT + Consulting GmbH.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { expect, type JSHandle, type Page } from "@playwright/test";

import type { Room } from "matrix-js-sdk/src/matrix";
import { type Client } from "../pages/client";

/**
 * Resolves when the room, as the given client sees it, matches the predicate.
 * @param client Client instance that can be user or bot
 * @param roomId room id to find room and check
 * @param predicate defines condition that is used to check the room state. It runs in the page, so it cannot use
 *   variables from the test: pass anything it needs as `arg`.
 * @param arg passed to the predicate as its second argument
 */
export async function waitForRoom(
    client: Client,
    roomId: string,
    predicate: (room: Room, arg: string | undefined) => boolean,
    arg?: string,
): Promise<void> {
    await expect
        .poll(async () => {
            const room = await client.evaluateHandle((cli, roomId) => cli.getRoom(roomId), roomId);
            try {
                if (await room.evaluate((room) => room === null)) return false;
                return await (room as JSHandle<Room>).evaluate(predicate, arg);
            } finally {
                await room.dispose();
            }
        })
        .toBe(true);
}

/**
 * Resolves when the given client has received the event.
 * @param client Client instance that can be user or bot
 * @param roomId the room the event was sent to
 * @param eventId the event to wait for
 */
export async function waitForEvent(client: Client, roomId: string, eventId: string): Promise<void> {
    await expect
        .poll(() =>
            client.evaluate((cli, { roomId, eventId }) => !!cli.getRoom(roomId)?.findEventById(eventId), {
                roomId,
                eventId,
            }),
        )
        .toBe(true);
}

export async function selectHomeserver(page: Page, homeserverUrl: string) {
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByRole("textbox", { name: "Other account provider" }).fill(homeserverUrl);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    // wait for the dialog to go away
    await expect(page.locator(".mx_ServerPickerDialog")).toHaveCount(0);

    await expect(page.locator(".mx_Spinner")).toHaveCount(0);
    await expect(page.locator(".mx_ServerPicker_server")).toHaveText(homeserverUrl);
}

export const CommandOrControl = process.platform === "darwin" ? "Meta" : "Control";
