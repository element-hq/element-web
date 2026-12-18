/*
Copyright 2024 New Vector Ltd.
Copyright 2023 Suguru Hirahara

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/
import { test, expect } from "../../element-web-test";
import { viewRoomSummaryByName } from "./utils";
import { getSampleFilePath } from "../../sample-files";
import type { ElementAppPage } from "../../pages/ElementAppPage";

const ROOM_NAME = "Test room";
const NAME = "Alice";

async function uploadFile(app: ElementAppPage, sampleFile: string) {
    // Upload a file from the message composer
    await app.composerUploadFiles("room", getSampleFilePath(sampleFile));
    // Wait until the file is sent
    await expect(app.page.locator(".mx_RoomView_statusArea_expanded")).not.toBeVisible();
    await expect(app.page.locator(".mx_RoomView_body .mx_EventTile").last().getByRole("status")).toHaveAccessibleName(
        "Your message was sent",
    );
}

test.describe("FilePanel", () => {
    // These tests load authenticated media, which needs the service worker. WebKit runs without one unless a
    // test asks for it (see playwright.config.ts).
    test.use({ serviceWorkers: "allow" });
    test.use({
        displayName: NAME,
    });

    test.beforeEach(async ({ page, user, app }) => {
        await app.client.createRoom({ name: ROOM_NAME });

        // Open the file panel
        await viewRoomSummaryByName(page, app, ROOM_NAME);
        await page.getByRole("menuitem", { name: "Files" }).click();
        await expect(page.locator(".mx_FilePanel")).toBeVisible();
    });

    test.describe("render", () => {
        test("should render empty state", { tag: "@screenshot" }, async ({ page }) => {
            // Wait until the information about the empty state is rendered
            await expect(page.locator(".mx_EmptyState")).toBeVisible();

            // Take a snapshot of RightPanel - fix https://github.com/vector-im/element-web/issues/25332
            await expect(page.locator(".mx_RightPanel")).toMatchScreenshot("empty.png");
        });

        // Firefox reports .ogg files as video rather than audio, so Element does not show the audio player for them:
        // https://github.com/element-hq/element-web/issues/7370
        test("should list tiles on the panel", { tag: ["@screenshot", "@no-firefox"] }, async ({ page, app }) => {
            // Upload multiple files
            await uploadFile(app, "riot.png"); // Image
            await uploadFile(app, "1sec.ogg"); // Audio
            await uploadFile(app, "matrix-org-client-versions.json"); // JSON

            const roomViewBody = page.locator(".mx_RoomView_body");
            // Assert that all of the file were uploaded and rendered
            await expect(roomViewBody.locator(".mx_EventTile")).toHaveCount(3);

            // Assert that the image exists and has the alt string
            await expect(
                roomViewBody.locator(".mx_EventTile").filter({ has: page.locator("img[alt='riot.png']") }),
            ).toBeVisible();

            // Assert that the audio player is rendered
            await expect(roomViewBody.getByRole("region", { name: "Audio player" })).toBeVisible();

            // Assert that the file is rendered as a preview tile with its name and a download button
            const fileTile = roomViewBody.locator(".mx_EventTile").last();
            await expect(fileTile.getByText(/matrix.*?\.json/)).toBeVisible();
            await expect(fileTile.getByRole("button", { name: "Download" })).toBeVisible();

            const filePanel = page.locator(".mx_FilePanel");
            // Assert that the file panel is opened inside mx_RightPanel and visible
            await expect(filePanel).toBeVisible();

            const filePanelMessageList = filePanel.locator(".mx_RoomView_MessageList");

            // The panel renders EventTileView file tiles without legacy layout attributes.
            await expect(filePanelMessageList.locator(".mx_EventTile").first()).not.toHaveAttribute("data-layout");

            // Assert that all of the file tiles are rendered
            await expect(filePanelMessageList.locator(".mx_EventTile")).toHaveCount(3);

            // Assert that the download links are rendered for the image and the audio file, which embed
            // the classic file body as their download-only fallback
            await expect(filePanelMessageList.locator(".mx_MFileBody")).toHaveCount(2);

            // Assert that the sender of the files is rendered on all of the tiles
            await expect(filePanelMessageList.getByText(NAME)).toHaveCount(3);

            // Detect the image file
            const image = filePanelMessageList
                .locator(".mx_EventTile")
                .filter({ has: page.locator("img[alt='riot.png']") })
                .getByTestId("event-tile-slot-body");
            // Assert that the image is specified as thumbnail and has the alt string
            await expect(image.locator("img.mx_ImageBody_image")).toBeVisible();
            await expect(image.locator("img[alt='riot.png']")).toBeVisible();

            // Detect the audio file
            const audio = filePanelMessageList.getByRole("region", { name: "Audio player" });
            // Assert that the play button is rendered
            await expect(audio.getByRole("button", { name: "Play" })).toBeVisible();

            // Detect the JSON file
            // Assert that the file is rendered as a preview tile with its name and a download button
            const file = filePanelMessageList.locator(".mx_EventTile").last();
            await expect(file.getByText(/matrix.*?\.json/)).toBeVisible();
            await expect(file.getByRole("button", { name: "Download" })).toBeVisible();

            // Make the viewport tall enough to display all of the file tiles on FilePanel
            await page.setViewportSize({ width: 800, height: 1000 });

            // In case the panel is scrollable on the resized viewport
            // Assert that the value for flexbox is applied
            // WebKit reports the value as "flex-end"
            await expect(filePanel.locator(".mx_ScrollPanel .mx_RoomView_MessageList")).toHaveCSS(
                "justify-content",
                /^(flow|flex)-end$/,
            );
            // Assert that all of the file tiles are visible before taking a snapshot
            await expect(filePanelMessageList.locator(".mx_ImageBody")).toBeVisible(); // top
            await expect(filePanelMessageList.locator(".mx_MAudioBody")).toBeVisible(); // middle
            const timestampedTile = filePanelMessageList
                .locator(".mx_EventTile")
                .filter({ has: page.getByTestId("event-tile-slot-timestamp") })
                .last();
            const senderDetails = timestampedTile.getByTestId("event-tile-slot-sender");
            await expect(senderDetails.locator(".mx_DisambiguatedProfile")).toBeVisible();
            await expect(
                timestampedTile.getByTestId("event-tile-slot-timestamp").locator(".mx_MessageTimestamp"),
            ).toBeVisible();

            // Take a snapshot of file tiles list on FilePanel
            await expect(filePanelMessageList).toMatchScreenshot("file-tiles-list.png", {
                // Exclude timestamps & flaky seek bar from snapshot
                mask: [page.getByTestId("audio-player-seek")],
                css: `
                    .mx_MessageTimestamp {
                        visibility: hidden;
                    }
                `,
            });
        });

        // Firefox reports .ogg files as video rather than audio, so Element does not show the audio player for them:
        // https://github.com/element-hq/element-web/issues/7370
        test(
            "should render the audio player and play the audio file on the panel",
            { tag: "@no-firefox" },
            async ({ page, app }) => {
                // Upload an image file
                await uploadFile(app, "1sec.ogg");

                const audioBody = page.getByTestId("right-panel").getByRole("region", { name: "Audio player" });

                // Assert that the audio player is rendered
                // Assert that the audio file information is rendered;
                await expect(audioBody.getByText("1sec.ogg")).toBeVisible(); // extension
                await expect(audioBody.getByRole("time")).toHaveText("00:01"); // duration
                await expect(audioBody.getByText("(3.56 KB)")).toBeVisible(); // actual size;

                // Assert that the duration counter is 00:01 before clicking the play button
                await expect(audioBody.getByRole("time")).toHaveText("00:01");

                // Assert that the counter is zero before clicking the play button
                await expect(audioBody.getByRole("timer")).toHaveText("00:00");

                // Click the play button
                await audioBody.getByRole("button", { name: "Play" }).click();

                // Assert that the pause button is rendered
                await expect(audioBody.getByRole("button", { name: "Pause" })).toBeVisible();

                // Assert that the timer is reset when the audio file finished playing
                await expect(audioBody.getByRole("timer")).toHaveText("00:00");

                // Assert that the play button is rendered
                await expect(audioBody.getByRole("button", { name: "Play" })).toBeVisible();
            },
        );

        test("should render file size in kibibytes on a file tile", async ({ page, app }) => {
            const size = "1.07 KB"; // actual file size in kibibytes (1024 bytes)

            // Upload a file
            await uploadFile(app, "matrix-org-client-versions.json");

            const tile = page.locator(".mx_FilePanel .mx_EventTile");
            // Assert that the file size is displayed in kibibytes, not kilobytes (1000 bytes)
            // See: https://github.com/vector-im/element-web/issues/24866
            // The panel renders files as a preview tile, which shows the size as the tile body.
            await expect(tile.getByText(size)).toBeVisible();
        });
    });

    test.describe("download", () => {
        test("should download an image via the link on the panel", async ({ page, app, context }) => {
            // Upload an image file
            await uploadFile(app, "riot.png");

            // Detect the image file on the panel
            const imageTile = page
                .locator(".mx_FilePanel .mx_RoomView_MessageList .mx_EventTile")
                .filter({ has: page.locator("img[alt='riot.png']") });
            const link = imageTile.getByTestId("event-tile-slot-body").getByRole("link", { name: /^Download/ });

            const downloadPromise = page.waitForEvent("download");

            // Click the anchor link (not the image itself)
            await link.click();

            const download = await downloadPromise;
            expect(download.suggestedFilename()).toBe("riot.png");
        });
    });
});
