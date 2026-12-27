/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { Locator } from "@playwright/test";
import type { Visibility } from "matrix-js-sdk/src/matrix";
import { test, expect } from "../../element-web-test";
import { Bot } from "../../pages/bot";

const room1Name = "Room 1";
const room2Name = "Room 2";
const unknownRoomAlias = "#unknownroom:example.com";
const permalinkPrefix = "https://matrix.to/#/";

const getPill = (locator: Locator, label: string) => {
    return locator.locator(".mx_Pill_text", { hasText: new RegExp("^" + label + "$", "g") });
};

test.describe("permalinks", () => {
    test.use({
        displayName: "Alice",
    });

    test("shoud render permalinks as expected", { tag: "@screenshot" }, async ({ page, app, user, homeserver }) => {
        const bob = new Bot(page, homeserver, { displayName: "Bob" });
        const charlotte = new Bot(page, homeserver, { displayName: "Charlotte" });
        await bob.prepareClient();
        await charlotte.prepareClient();

        // We don't use a bot for danielle as we want a stable MXID.
        const danielleId = `@danielle:${user.homeServer}`;

        const room1Id = await app.client.createRoom({ name: room1Name });
        const room2Id = await app.client.createRoom({ name: room2Name });

        await app.viewRoomByName(room1Name);

        await app.client.inviteUser(room1Id, bob.credentials!.userId);
        await app.client.inviteUser(room2Id, charlotte.credentials!.userId);

        await app.client.sendMessage(room1Id, {
            "msgtype": "m.text",
            "body": "At room mention: @room",
            "m.mentions": { room: true },
        });

        await app.client.sendMessage(room1Id, `Permalink to Room 2: ${permalinkPrefix}${room2Id}`);
        await app.client.sendMessage(
            room1Id,
            `Permalink to an unknown room alias: ${permalinkPrefix}${unknownRoomAlias}`,
        );

        const event1Response = await bob.sendMessage(room1Id, "Hello");
        await app.client.sendMessage(
            room1Id,
            `Permalink to a message in the same room: ${permalinkPrefix}${room1Id}/${event1Response.event_id}`,
        );

        const event2Response = await charlotte.sendMessage(room2Id, "Hello");
        await app.client.sendMessage(
            room1Id,
            `Permalink to a message in another room: ${permalinkPrefix}${room2Id}/${event2Response.event_id}`,
        );

        await app.client.sendMessage(room1Id, `Permalink to an unknown message: ${permalinkPrefix}${room1Id}/$abc123`);

        await app.client.sendMessage(
            room1Id,
            `Permalink to a user in the room: ${permalinkPrefix}${bob.credentials!.userId}`,
        );
        await app.client.sendMessage(
            room1Id,
            `Permalink to a user in another room: ${permalinkPrefix}${charlotte.credentials!.userId}`,
        );
        await app.client.sendMessage(
            room1Id,
            `Permalink to a user with whom alice doesn't share a room: ${permalinkPrefix}${danielleId}`,
        );

        const timeline = page.locator(".mx_RoomView_timeline");
        getPill(timeline, "@room");

        getPill(timeline, room2Name);
        getPill(timeline, unknownRoomAlias);

        getPill(timeline, "Message from Bob");
        getPill(timeline, `Message in ${room2Name}`);
        getPill(timeline, "Message");

        getPill(timeline, "Bob");
        getPill(timeline, "Charlotte");
        // This is the permalink to Danielle's profile. It should only display the MXID
        // because the profile is unknown (not sharing any room with Danielle).
        getPill(timeline, danielleId);

        await expect(timeline).toMatchScreenshot("permalink-rendering.png", {
            // Exclude timestamps from the snapshot, for consistency.
            css: `
                .mx_MessageTimestamp {
                    visibility: hidden;
                }
            `,
        });
    });

    test("should name an unknown room from its summary", async ({ page, user, bot }) => {
        // Not world readable, so the client doesn't peek and the join prompt relies on the room summary
        const roomId = await bot.createRoom({
            name: "Summary room",
            room_alias_name: "summaryroom",
            visibility: "public" as Visibility,
        });
        const { event_id: eventId } = await bot.sendMessage(roomId, "Hello");

        await page.goto(`/#/room/#summaryroom:${user.homeServer}/${eventId}`);

        await expect(page.getByText("Summary room can't be previewed. Do you want to join it?")).toBeVisible();
    });
});

test.describe("triple-click message selection", () => {
    test.use({
        displayName: "Alice",
    });

    test("should select entire message line when triple-clicking on message with pills", async ({
        page,
        app,
        user,
        bot,
    }) => {
        await bot.prepareClient();

        const roomId = await app.client.createRoom({ name: "Test Room" });
        await app.client.inviteUser(roomId, bot.credentials!.userId);
        await app.viewRoomByName("Test Room");

        // Send a message with user and room pills
        await app.client.sendMessage(
            roomId,
            `Testing triple-click message selection. ` +
                `User: ${permalinkPrefix}${bot.credentials!.userId}, ` +
                `Room: ${permalinkPrefix}${roomId}, ` +
                `Message: ${permalinkPrefix}${roomId}/$dummy-event, ` +
                `and @room mention.`,
        );

        const timeline = page.locator(".mx_RoomView_timeline");
        const messageTile = timeline.locator(".mx_EventTile").last();

        // Triple-click on the message body to select its entire content
        const messageBody = messageTile.getByTestId("event-tile-slot-body");
        await messageBody.click({ clickCount: 3 });

        // Get the expected text content of the message, including pills
        const expectedText = await messageBody.innerText();

        // Get the currently selected text from the page
        const selectedText = await page.evaluate(() => {
            const selection = window.getSelection();
            return selection ? selection.toString().trim() : "";
        });

        // Verify that the selected text matches the message content. The pills' avatar initials are made
        // upper case with CSS, which Firefox does not apply to the selection's text, so ignore case.
        expect(selectedText.toLowerCase()).toBe(expectedText.toLowerCase());
    });
});
