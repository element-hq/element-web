/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { AccountDataEvents } from "matrix-js-sdk/src/matrix";
import { test, expect } from "../../element-web-test";
import { Bot } from "../../pages/bot";

test.describe("Room Directory", () => {
    test.use({
        displayName: "Alice",
    });

    test("should switch between existing dm rooms without a loader", async ({ page, homeserver, app, user }) => {
        const bob = new Bot(page, homeserver, { displayName: "Bob" });
        await bob.prepareClient();
        const charlie = new Bot(page, homeserver, { displayName: "Charlie" });
        await charlie.prepareClient();

        // create dms with bob and charlie
        await app.client.evaluate(
            async (cli, { bob, charlie }) => {
                const bobRoom = await cli.createRoom({ is_direct: true });
                const charlieRoom = await cli.createRoom({ is_direct: true });
                await cli.invite(bobRoom.room_id, bob);
                await cli.invite(charlieRoom.room_id, charlie);
                await cli.setAccountData("m.direct" as keyof AccountDataEvents, {
                    [bob]: [bobRoom.room_id],
                    [charlie]: [charlieRoom.room_id],
                });
            },
            {
                bob: bob.credentials!.userId,
                charlie: charlie.credentials!.userId,
            },
        );

        await app.viewRoomByName("Bob");

        // One-off check because the loader is only visible for a short period and we want to make sure it is never
        // displayed when switching these rooms. An expect() with `{ timeout: 1 }` is not used as the 1ms deadline can
        // expire before WebKit answers, which fails the assertion even though there is no loader.
        expect(await page.locator(".mx_RoomPreviewBar_spinnerTitle").isVisible()).toBe(false);
        // confirm the room was loaded
        await expect(page.getByText("Bob joined the room")).toBeVisible();

        await app.viewRoomByName("Charlie");
        expect(await page.locator(".mx_RoomPreviewBar_spinnerTitle").isVisible()).toBe(false);
        // confirm the room was loaded
        await expect(page.getByText("Charlie joined the room")).toBeVisible();
    });

    // Firefox app bug: on returning to the room it lays out the timeline wrongly (`content-visibility: auto` on
    // .mx_RoomView_MessageList), so ScrollPanel measures bad offsets and restores the wrong scroll position.
    test(
        "should memorize the timeline position when switch Room A -> Room B -> Room A",
        { tag: "@no-firefox" },
        async ({ page, app, user }) => {
            // Create the two rooms
            const roomAId = await app.client.createRoom({ name: "Room A" });
            const roomBId = await app.client.createRoom({ name: "Room B" });
            // Display Room A
            await app.viewRoomById(roomAId);

            // Send the first message and get the event ID
            const { event_id: eventId } = await app.client.sendMessage(roomAId, { body: "test0", msgtype: "m.text" });
            // Send 49 more messages
            for (let i = 1; i < 50; i++) {
                await app.client.sendMessage(roomAId, { body: `test${i}`, msgtype: "m.text" });
            }

            // Wait for all the messages to be displayed
            await expect(
                page.locator(".mx_EventTile").last().getByTestId("event-tile-slot-body").getByText("test49"),
            ).toBeVisible();

            // Display the first message
            await page.goto(`/#/room/${roomAId}/${eventId}`);

            // Wait for the first message to be displayed
            await expect(page.getByTestId("event-tile-slot-body").getByText("test0")).toBeInViewport();

            // Display Room B
            await app.viewRoomById(roomBId);

            // Let the app settle to avoid flakiness
            await expect(page.locator(".mx_RoomHeader").getByRole("heading", { level: 1 })).toHaveText("Room B");

            // Display Room A
            await app.viewRoomById(roomAId);

            // The timeline should display the first message
            // The previous position before switching to Room B should be remembered
            await expect(page.getByTestId("event-tile-slot-body").getByText("test0")).toBeInViewport();
        },
    );
});
