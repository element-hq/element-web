/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type FrameLocator, type Page } from "@playwright/test";
import {
    dismissServiceWorkerToast,
    populateLocalStorageWithCredentials,
    rejectToast,
    routeConfigJson,
} from "@element-hq/element-web-playwright-common";

import { test, expect, hideReleaseAnnouncements } from "../../element-web-test";

/**
 * A real call between two users through the real Element Call, against a real MatrixRTC backend (Synapse +
 * LiveKit + lk-jwt-service, started by the `matrixRTC` worker option). Two browser contexts, media flowing
 * both ways.
 *
 * Run once per embedding: the widget in an iframe (the `widgets/element-call/` deployment webpack copies
 * out of `@element-hq/element-call-embedded`) and, behind `feature_element_call_react`, the in-process
 * React component (`@element-hq/element-call-component`). Both are the copy the build under test ships and
 * both end up talking to the same SFU, so this is where the two are held to the same standard. Everything
 * else about either embedding (call parameters, persistence, PiP, room switching) is covered against
 * stand-ins in `element-call.spec.ts`; this spec exists for the one thing a stand-in cannot show, namely
 * that media arrives.
 */
test.use({
    matrixRTC: true,
    displayName: "Alice",
});

/** Dismisses what a freshly logged-in Element Web shows before the room is usable. */
async function settleNewSession(page: Page): Promise<void> {
    await rejectToast(page, "Verify this device");
    await rejectToast(page, "Notifications");
}

/**
 * This is an additional step to test CSS layering for element call.
 * In "react" mode we opt to not load the compound-web styles twice but only have one copy.
 * This is saving significant bandwidth but adds complexity.
 *
 * This test makes sure we dont mess up our css layering for EC.
 *
 * We run it as a side procedure of this playwright test:
 *  - its best to test this in a full browser env.
 *  - its unnecassary to restart a new playwright session just for this test.
 */
async function testCSSLayering(page: Page) {
    // Checks that Element Web layers the stylesheets correctly when Element Call is embedded as
    // a React component.
    //  - Element Call ships a CSS reset (its `normalize` layer) that zeroes btn margins.
    //  - we want the `compound-web` layer to take precedence over the normalize layer.
    //
    // For this test, we add a rule to the `compound-web` layer that gives a probe
    // button a 3px margin (which is also effected by the reset/normalise) and place
    // it inside Element Call's root.
    // (normalise.css only targets: [data-element-call-root] + children).
    //
    // The test: does `compound-web` beat the reset = the margin survives
    //
    // This is a better test than inspecting a real Compound button, which would break whenever Compound
    // changes its own margins.
    //
    const probeMargin = await page.evaluate(() => {
        const style = document.createElement("style");
        style.textContent = "@layer compound-web { [data-cascade-probe] { margin: 3px; } }";
        document.head.appendChild(style);
        const probe = document.createElement("button");
        probe.setAttribute("data-cascade-probe", "");
        document.querySelector("[data-element-call-root]")!.appendChild(probe);
        const margin = getComputedStyle(probe).margin;
        probe.remove();
        style.remove();
        return margin;
    });
    expect(probeMargin).toBe("3px");
}

for (const embedding of ["widget", "react"] as const) {
    test.describe(`Element Call full call (${embedding})`, () => {
        test.use({
            config: {
                features: {
                    feature_element_call_react: embedding === "react",
                },
            },
        });

        /**
         * Where Element Call's own DOM lives. The widget is an iframe; the component renders straight into
         * the call view. Either way the locators are page-level, because the call lives in the persisted
         * element attached to `<body>` so that it survives navigation.
         */
        const callScope = (page: Page): FrameLocator | Page =>
            embedding === "widget" ? page.frameLocator('iframe[title="Element Call"]') : page;

        // In Firefox the call connects and both sides see each other, but the room view does not come back after
        // Alice leaves the call, which is the last step. Not yet understood.
        test(
            "two users hold a call",
            { tag: "@no-firefox" },
            async ({ page, app, user, homeserver, browser, config }, testInfo) => {
                // Two Element Web sessions plus a real media connection: well beyond the default budget
                test.setTimeout(180_000);
                await settleNewSession(page);

                // Bob: a second logged-in Element Web in its own browser context, built from the same pieces
                // as the `user` fixture. `Developer.elementCallMockComponent` is off by default, so on the
                // React embedding both get the real component.
                // The homeserver is worker-scoped and shared with the other embedding's run of this test.
                const bob = await homeserver.registerUser(`bob-${embedding}`, "password", "Bob");
                const bobContext = await browser.newContext({
                    baseURL: new URL(page.url()).origin,
                    // The project knows how its browser is given the microphone and camera (see playwright.config.ts)
                    permissions: testInfo.project.use.permissions,
                });
                const bobPage = await bobContext.newPage();
                // The `page` fixture does this for Alice
                await dismissServiceWorkerToast(bobPage);
                await routeConfigJson(bobContext, homeserver.baseUrl, hideReleaseAnnouncements(config));
                await populateLocalStorageWithCredentials(bobPage, bob);

                // A plain, unencrypted room with both in it. Element Web's own room creation lets everyone
                // send call membership events; the raw API keeps the default of 50, which would leave Bob
                // unable to join.
                const roomId = await app.client.createRoom({
                    name: "Call room",
                    invite: [bob.userId],
                    power_level_content_override: { events: { "org.matrix.msc3401.call.member": 0 } },
                });
                await homeserver.csApi.request("POST", `/v3/join/${roomId}`, bob.accessToken, {});

                // Bob is already looking at the room when the call starts
                await bobPage.goto(`/#/room/${roomId}`);
                await bobPage.waitForSelector(".mx_MatrixChat", { timeout: 30_000 });
                await settleNewSession(bobPage);
                await expect(bobPage.getByRole("heading", { name: "Call room", level: 1 })).toBeVisible();

                // Alice starts the call and joins from Element Call's lobby
                await app.viewRoomById(roomId);
                await expect(page.getByText("Bob joined the room")).toBeVisible();
                await page.getByRole("button", { name: "Video call" }).click();
                await page.getByRole("menuitem", { name: "Element Call" }).click();
                await expect(callScope(page).getByTestId("lobby_joinCall")).toBeVisible({ timeout: 60_000 });
                if (embedding === "react") await expect(page.locator("iframe")).toHaveCount(0);
                await callScope(page).getByTestId("lobby_joinCall").click();
                await expect(callScope(page).getByTestId("videoTile")).toHaveCount(1, { timeout: 30_000 });

                // Bob sees the call appear in the room header and joins from the lobby
                await bobPage.getByTestId("join-call-button").click();
                await expect(callScope(bobPage).getByTestId("lobby_joinCall")).toBeVisible({ timeout: 60_000 });
                await callScope(bobPage).getByTestId("lobby_joinCall").click();

                // Both see two tiles carrying media
                for (const p of [page, bobPage]) {
                    await expect(callScope(p).getByTestId("videoTile")).toHaveCount(2, { timeout: 30_000 });
                    await expect(callScope(p).getByText("Waiting for media...")).toHaveCount(0, { timeout: 15_000 });
                    await expect(callScope(p).locator("video").filter({ visible: true })).toHaveCount(2, {
                        timeout: 15_000,
                    });
                }

                if (embedding === "react") {
                    await testCSSLayering(page);
                }

                // Bob leaves; Alice sees him go
                await callScope(bobPage).getByTestId("incall_leave").click();
                await expect(callScope(page).getByTestId("videoTile")).toHaveCount(1, { timeout: 30_000 });

                // Alice leaves; the room view is back and nothing is left to join
                await callScope(page).getByTestId("incall_leave").click();
                await expect(page.getByRole("textbox", { name: "Send an unencrypted message…" })).toBeVisible({
                    timeout: 30_000,
                });
                await expect(page.getByTestId("join-call-button")).not.toBeVisible();

                await bobContext.close();
            },
        );

        test.describe("in a video room", () => {
            test.use({
                config: {
                    features: {
                        feature_element_call_react: embedding === "react",
                        feature_video_rooms: true,
                        feature_element_call_video_rooms: true,
                    },
                },
            });

            test(
                "starts with the microphone and camera off",
                { tag: ["@no-firefox", "@no-webkit"] },
                async ({ page, app, user }) => {
                    await settleNewSession(page);
                    const roomId = await app.client.createRoom({
                        name: "Video room",
                        creation_content: { type: "org.matrix.msc3417.call" },
                    });

                    // A video room opens Element Call's lobby straight away
                    await app.viewRoomById(roomId);
                    await expect(callScope(page).getByTestId("lobby_joinCall")).toBeVisible({ timeout: 60_000 });

                    // The switches are only usable once Element Call has found the (fake) devices, which it would
                    // otherwise turn on
                    const microphone = callScope(page).getByRole("switch", { name: /microphone$/ });
                    const camera = callScope(page).getByRole("switch", { name: /video$/ });
                    await expect(microphone).toBeEnabled();
                    await expect(camera).toBeEnabled();
                    await expect(microphone).not.toBeChecked();
                    await expect(camera).not.toBeChecked();
                },
            );
        });
    });
}
