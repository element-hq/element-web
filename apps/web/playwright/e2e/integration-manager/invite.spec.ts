/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { FrameLocator, Page } from "@playwright/test";
import { test, expect } from "../../element-web-test";
import { openIntegrationManager } from "./utils";
import { allowWidgetToLoad } from "../widgets/utils";
import type { ElementAppPage } from "../../pages/ElementAppPage";
import type { UserWidget } from "../../../src/utils/WidgetUtils-types.ts";

const ROOM_NAME = "Integration Manager Test";
const BOT_DISPLAY_NAME = "Bob";
const WIDGET_ID = "same-origin-widget";
const WIDGET_NAME = "Same origin widget";

const INTEGRATION_MANAGER_TOKEN = "DefinitelySecret_DoNotUseThisForReal";
// Served both as the integration manager and as a room widget from the same origin. It asks its parent to invite
// the user ID typed in, into the room named in its URL, and shows the response to that request.
const INTEGRATION_MANAGER_HTML = `
    <html lang="en">
        <head>
            <title>Fake Integration Manager</title>
        </head>
        <body>
            <label>User ID <input type="text" id="user-id"/></label>
            <button id="invite">Request invite</button>
            <output id="response" aria-label="Response">No response</output>
            <script>
                document.getElementById("invite").onclick = () => {
                    window.parent.postMessage(
                        {
                            action: "invite",
                            room_id: new URLSearchParams(window.location.search).get("room_id"),
                            user_id: document.getElementById("user-id").value,
                        },
                        "*",
                    );
                };
                window.addEventListener("message", (event) => {
                    // Ignore the widget API, which is also spoken to the page when it is a widget
                    if (event.data?.action !== "invite" || !event.data.response) return;
                    document.getElementById("response").innerText = JSON.stringify(event.data.response);
                });
            </script>
        </body>
    </html>
`;

/** The integration manager's iframe, inside its dialog. */
function getManager(page: Page): FrameLocator {
    return page.frameLocator('iframe[title="Integration manager"]');
}

/** Asks for the given user to be invited from the page in the given frame. */
async function requestInvite(frame: FrameLocator, userId: string): Promise<void> {
    await frame.getByRole("textbox", { name: "User ID" }).fill(userId);
    await frame.getByRole("button", { name: "Request invite" }).click();
}

/** The membership of the given user in the given room, as the client sees it. */
function getMembership(app: ElementAppPage, roomId: string, userId: string): Promise<string | undefined> {
    return app.client.evaluate((client, { roomId, userId }) => client.getRoom(roomId)?.getMember(userId)?.membership, {
        roomId,
        userId,
    });
}

test.describe("Integration Manager: Invite", () => {
    test.use({
        displayName: "Alice",
        room: async ({ user, app }, use) => {
            const roomId = await app.client.createRoom({ name: ROOM_NAME });
            await use({ roomId });
        },
        botCreateOpts: {
            displayName: BOT_DISPLAY_NAME,
            // Leave the invite pending, so that the test can see it was sent
            autoAcceptInvites: false,
        },
    });

    let integrationManagerUrl: string;
    test.beforeEach(async ({ page, webserver }) => {
        integrationManagerUrl = webserver.start(INTEGRATION_MANAGER_HTML);

        await page.addInitScript(
            ({ token, integrationManagerUrl }) => {
                window.localStorage.setItem(`mx_scalar_token_at_${integrationManagerUrl}`, token);
            },
            {
                token: INTEGRATION_MANAGER_TOKEN,
                integrationManagerUrl,
            },
        );
    });

    test.beforeEach(async ({ page, user, app, room }) => {
        await app.client.setAccountData("m.widgets", {
            "m.integration_manager": {
                content: {
                    type: "m.integration_manager",
                    name: "Integration Manager",
                    url: integrationManagerUrl,
                    data: {
                        api_url: integrationManagerUrl,
                    },
                },
                id: "integration-manager",
            } as unknown as UserWidget,
        });

        // Succeed when checking the token is valid
        await page.route(
            `${integrationManagerUrl}/account?scalar_token=${INTEGRATION_MANAGER_TOKEN}*`,
            async (route) => {
                await route.fulfill({
                    json: {
                        user_id: user.userId,
                    },
                });
            },
        );

        await app.viewRoomByName(ROOM_NAME);
    });

    test("should invite the user once confirmed, and tell the manager", async ({ page, app, bot, room }) => {
        const botId = bot.credentials!.userId;
        await openIntegrationManager(app);
        const manager = getManager(page);
        await requestInvite(manager, botId);

        const dialog = page.getByRole("dialog", { name: `Invite ${botId} to this room?` });
        await expect(dialog).toBeVisible();
        await expect(dialog.getByText(ROOM_NAME)).toBeVisible();
        await dialog.getByRole("button", { name: "Invite" }).click();

        await expect.poll(() => getMembership(app, room.roomId, botId)).toBe("invite");
        await expect(manager.getByRole("status", { name: "Response" })).toHaveText(JSON.stringify({ success: true }));
    });

    test(
        "should show the confirmation on top of the manager, which stays open underneath",
        { tag: "@screenshot" },
        async ({ page, app }) => {
            // A fixed user ID, as the screenshots show it. Nobody on the test homeserver has it, so it is shown
            // without a profile, which is quickly found to be missing.
            const userId = "@namebot:localhost";
            await openIntegrationManager(app);
            const manager = getManager(page);
            const managerFrame = page.getByTitle("Integration manager", { exact: true });
            await expect(manager.getByRole("button", { name: "Request invite" })).toBeVisible();
            await expect(managerFrame).toMatchScreenshot("manager.png");

            await requestInvite(manager, userId);
            const dialog = page.getByRole("dialog", { name: `Invite ${userId} to this room?` });
            // Once the profile lookup is over, the user ID is shown as both the name and the ID of the invitee
            await expect(dialog.getByText(userId, { exact: true })).toHaveCount(2);
            await expect(dialog).toMatchScreenshot("invite-dialog.png");
            // The area of the manager, which the confirmation is shown on top of
            await expect(managerFrame).toMatchScreenshot("invite-dialog-over-manager.png");

            // The manager was not reloaded: it still has what was typed into it
            await expect(manager.getByRole("textbox", { name: "User ID" })).toHaveValue(userId);
        },
    );

    test("should not invite the user when declined, and tell the manager", async ({ page, app, bot, room }) => {
        const botId = bot.credentials!.userId;
        await openIntegrationManager(app);
        const manager = getManager(page);
        await requestInvite(manager, botId);

        const dialog = page.getByRole("dialog", { name: `Invite ${botId} to this room?` });
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(dialog).not.toBeVisible();

        await expect(manager.getByRole("status", { name: "Response" })).toHaveText(
            JSON.stringify({ error: { message: "The invite was declined." } }),
        );
        expect(await getMembership(app, room.roomId, botId)).toBeUndefined();
    });

    for (const key of ["Enter", "Space"]) {
        test(`should focus Cancel when asking, so that pressing ${key} does not invite`, async ({
            page,
            app,
            bot,
            room,
        }) => {
            const botId = bot.credentials!.userId;
            await openIntegrationManager(app);
            const manager = getManager(page);
            await requestInvite(manager, botId);

            const dialog = page.getByRole("dialog", { name: `Invite ${botId} to this room?` });
            await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
            await page.keyboard.press(key);
            await expect(dialog).not.toBeVisible();

            await expect(manager.getByRole("status", { name: "Response" })).toHaveText(
                JSON.stringify({ error: { message: "The invite was declined." } }),
            );
            expect(await getMembership(app, room.roomId, botId)).toBeUndefined();
        });
    }

    test("should ignore invite requests from another frame with the manager's origin", async ({
        page,
        app,
        user,
        bot,
        room,
    }) => {
        // A room widget served from the integration manager's origin
        await app.client.sendStateEvent(
            room.roomId,
            "im.vector.modular.widgets",
            {
                id: WIDGET_ID,
                creatorUserId: user.userId,
                type: "custom",
                name: WIDGET_NAME,
                url: `${integrationManagerUrl}/widget?room_id=$matrix_room_id`,
            },
            WIDGET_ID,
        );
        await app.client.sendStateEvent(
            room.roomId,
            "io.element.widgets.layout",
            { widgets: { [WIDGET_ID]: { container: "top", index: 0, width: 100, height: 50 } } },
            "",
        );
        await allowWidgetToLoad(page);
        const widget = page.frameLocator(`iframe[title="${WIDGET_NAME}"]`);
        await expect(widget.getByRole("button", { name: "Request invite" })).toBeVisible();
        await widget.getByRole("textbox", { name: "User ID" }).fill("@mallory:example.org");

        await openIntegrationManager(app);
        // The manager's dialog covers the widget, so click its button without pointer events
        await widget.getByRole("button", { name: "Request invite" }).dispatchEvent("click");
        // Then have the manager ask, so that there is something to wait for
        const botId = bot.credentials!.userId;
        await requestInvite(getManager(page), botId);

        // Only the manager's request is asked about
        const dialog = page.getByRole("dialog", { name: `Invite ${botId} to this room?` });
        await expect(dialog).toBeVisible();
        await expect(page.getByRole("dialog", { name: /@mallory:example\.org/ })).toHaveCount(0);
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(dialog).not.toBeVisible();

        await expect(widget.getByRole("status", { name: "Response" })).toHaveText("No response");
        expect(await getMembership(app, room.roomId, "@mallory:example.org")).toBeUndefined();
    });
});
