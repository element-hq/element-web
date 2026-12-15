/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { createNewInstance, rejectToast } from "@element-hq/element-web-playwright-common";

import { expect, hideReleaseAnnouncements, test } from "../../element-web-test";
import { ElementAppPage } from "../../pages/ElementAppPage";
import { createRoom, sendMessageInCurrentRoom } from "./utils";

test.use({
    displayName: "Alice",
});

/** Tests for MSC4268: encrypted history sharing */
test.describe("History sharing", function () {
    // Each extra app instance shows a "Failed to load service worker" toast where service workers are blocked,
    // on top of the toast these tests wait for. WebKit runs without one unless a test asks for it (see
    // playwright.config.ts).
    test.use({ serviceWorkers: "allow" });
    test(
        "We should share history when sending invites",
        { tag: "@screenshot" },
        async (
            { labsFlags, browser, page: alicePage, user: aliceCredentials, app: aliceElementApp, homeserver },
            testInfo,
        ) => {
            // In this test, Alice creates an encrypted room and sends an event;
            // we then invite Bob, and ensure Bob can see the content.

            await aliceElementApp.client.bootstrapCrossSigning(aliceCredentials);
            await aliceElementApp.closeKeyStorageToast();

            await rejectToast(alicePage, "Notifications");

            // Register a second user, and open it in a second instance of the app
            const bobCredentials = await homeserver.registerUser(`user_${testInfo.testId}_bob`, "password", "Bob");
            const bobPage = await createNewInstance(browser, bobCredentials, hideReleaseAnnouncements({}), labsFlags);
            const bobElementApp = new ElementAppPage(bobPage);
            await bobElementApp.client.bootstrapCrossSigning(bobCredentials);
            await bobElementApp.closeKeyStorageToast();

            // Create the room and send a message
            await createRoom(alicePage, "TestRoom", true);

            // The default history visibility for private rooms is "invited",
            // so we need to change it to "shared" to ensure Bob can see the message when he joins.
            const roomId = await aliceElementApp.getCurrentRoomIdFromUrl();
            await aliceElementApp.client.sendStateEvent(roomId, "m.room.history_visibility", {
                history_visibility: "shared",
            });

            await sendMessageInCurrentRoom(alicePage, "A message from Alice");

            // Send the invite to Bob
            await aliceElementApp.inviteUserToCurrentRoom(bobCredentials.userId, { confirmUnknownUser: true });

            // Bob accepts the invite
            await bobElementApp.acceptInvitedRoomByName("TestRoom");

            // Bob should now be able to decrypt the event
            await expect(bobPage.getByText("A message from Alice")).toBeVisible();

            // Mask message timestamps and exclude RR avatars from the screenshot. Bob sometimes sees Alice's RR on the
            // previous event, which is surprising but not what we're testing here.
            const mask = [bobPage.getByTestId("event-tile-slot-timestamp")];
            await expect(bobPage.locator(".mx_RoomView_timeline")).toMatchScreenshot(
                "shared-history-invite-accepted.png",
                {
                    mask,
                    css: `
                    .mx_ReadReceiptGroup_container {
                        display: none !important;
                    }
                `,
                },
            );
        },
    );

    // This mocks a request, which WebKit cannot do while a service worker is in control. Without one, the toast
    // described above gets in the way.
    test(
        "Messages sent when we believed the room history was unshared should not be visible",
        { tag: "@no-webkit" },
        async (
            { labsFlags, browser, page: alicePage, user: aliceCredentials, app: aliceElementApp, homeserver },
            testInfo,
        ) => {
            test.setTimeout(60000);

            // In this test:
            //   1. Alice creates an encrypted room with Bob.
            //   2. She sets the history visibility to "shared", but Bob doesn't receive the memo
            //   3. Bob sends a message
            //   4. Alice invites Charlie
            //   5. Charlie can't see the message.

            await aliceElementApp.client.bootstrapCrossSigning(aliceCredentials);
            await aliceElementApp.closeKeyStorageToast();
            await createRoom(alicePage, "TestRoom", true);

            // Register a second user, and open it in a second instance of the app
            const bobCredentials = await homeserver.registerUser(`user_${testInfo.testId}_bob`, "password", "Bob");
            const bobPage = await createNewInstance(browser, bobCredentials, hideReleaseAnnouncements({}), labsFlags);
            const bobElementApp = new ElementAppPage(bobPage);
            await bobElementApp.client.bootstrapCrossSigning(bobCredentials);
            await bobElementApp.closeKeyStorageToast();

            // ... and a third
            const charlieCredentials = await homeserver.registerUser(
                `user_${testInfo.testId}_charlie`,
                "password",
                "Charlie",
            );
            const charliePage = await createNewInstance(
                browser,
                charlieCredentials,
                hideReleaseAnnouncements({}),
                labsFlags,
            );
            const charlieElementApp = new ElementAppPage(charliePage);
            await charlieElementApp.client.bootstrapCrossSigning(charlieCredentials);
            await charlieElementApp.closeKeyStorageToast();

            // Alice invites Bob, and Bob accepts
            const roomId = await aliceElementApp.getCurrentRoomIdFromUrl();
            await aliceElementApp.inviteUserToCurrentRoom(bobCredentials.userId, { confirmUnknownUser: true });
            await bobElementApp.acceptInvitedRoomByName("TestRoom");

            // The room now defaults to "invited" history visibility, so we need to set it to "shared" first
            await aliceElementApp.client.sendStateEvent(roomId, "m.room.history_visibility", {
                history_visibility: "shared",
            });
            await expect(
                bobPage.getByText("Alice made future room history visible to all room members."),
            ).toBeVisible();

            // Bob sends a message with "shared" visibility
            await sendMessageInCurrentRoom(bobPage, "Message1: 'shared' visibility");
            await expect(alicePage.getByText("Message1")).toBeVisible();

            // Alice sets the history visibility to "joined"
            await aliceElementApp.client.sendStateEvent(roomId, "m.room.history_visibility", {
                history_visibility: "joined",
            });
            await expect(
                bobPage.getByText(
                    "Alice made future room history visible to all room members, from the point they joined.",
                ),
            ).toBeVisible();

            // Bob stops syncing, and sends a message with "joined" visibility.
            // (Stopping syncing *before* sending the message means that the active sync will be flushed by sending the
            // message, so that Alice's change to the history viz below won't be seen by Bob.)
            await bobPage.route(`**/sync*`, (route) => route.fulfill({}));
            await sendMessageInCurrentRoom(bobPage, "Message2: 'joined' visibility");
            await expect(alicePage.getByText("Message2")).toBeVisible();

            // Alice changes the history viz, but Bob doesn't receive the memo
            await aliceElementApp.client.sendStateEvent(roomId, "m.room.history_visibility", {
                history_visibility: "shared",
            });
            await sendMessageInCurrentRoom(
                bobPage,
                "Message3: 'shared' visibility, but Bob thinks it is still 'joined'",
            );

            // Alice now invites Charlie
            await aliceElementApp.inviteUserToCurrentRoom(charlieCredentials.userId, { confirmUnknownUser: true });
            await charlieElementApp.acceptInvitedRoomByName("TestRoom");

            // Message1 should be visible
            // Message2 should be invisible
            // Message3 should be undecryptable
            await expect(charliePage.getByText("Message1")).toBeVisible();
            await expect(charliePage.getByText("You don't have access to this message")).toBeVisible();
        },
    );
});
