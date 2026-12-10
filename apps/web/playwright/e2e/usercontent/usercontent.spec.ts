/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { test, expect } from "../../element-web-test";
import { readSampleFile } from "../../sample-files";
import { type ElementAppPage } from "../../pages/ElementAppPage";

/**
 * The usercontent pages run in sandboxed iframes with an opaque origin, so they are built differently from the
 * rest of the app: see `usercontentPages` in vite.config.ts.
 */
test.describe("Usercontent sandboxes", () => {
    test.describe("with an attachment in a room", () => {
        // Firefox and WebKit block the service worker (see playwright.config.ts), so the attachment never loads there
        test.skip(
            ({ browserName }) => browserName !== "chromium",
            "needs the service worker to load authenticated media",
        );
        test.use({ displayName: "Alice" });

        /** Uploads a sample file and sends it to a new room as a file message, then opens the room. */
        async function sendFile(app: ElementAppPage, file: string, mimetype: string): Promise<void> {
            const roomId = await app.client.createRoom({ name: "Files" });
            const data = await readSampleFile(file, null);
            const { content_uri: url } = await app.client.uploadContent(data, { name: file, type: mimetype });
            await app.client.sendMessage(roomId, {
                msgtype: "m.file",
                body: file,
                url,
                info: { mimetype, size: data.length },
            });
            await app.viewRoomById(roomId);
        }

        test("downloads it through the download sandbox", async ({ page, app, user }) => {
            await sendFile(app, "one-page.pdf", "application/pdf");

            const tile = page.getByRole("listitem").filter({ hasText: "one-page.pdf" });
            const downloadPromise = page.waitForEvent("download");
            await tile.getByRole("button", { name: "Download" }).click();
            const download = await downloadPromise;

            expect(download.suggestedFilename()).toBe("one-page.pdf");
            // The sandbox downloads the file from a link of its own, to a blob it was handed
            expect(download.url()).toMatch(/^blob:/);
        });

        test("shows it in the PDF viewer sandbox", async ({ page, app, user }) => {
            await sendFile(app, "one-page.pdf", "application/pdf");

            const tile = page.getByRole("listitem").filter({ hasText: "one-page.pdf" });
            await tile.getByRole("button", { name: "Open PDF" }).click();

            // The viewer only learns the page count from the sandbox, once it has laid the document out
            await expect(page.getByLabel("Page 1 of 1")).toBeVisible();
            const viewer = page.frameLocator('iframe[src*="usercontent/pdf/"]');
            await expect(viewer.getByText("Hello from Element")).toBeVisible();
        });
    });

    test.describe("in every browser", () => {
        test("the download sandbox makes a link to the file it is given", async ({ page }) => {
            await page.goto("/");
            await page.evaluate(
                () =>
                    new Promise<void>((resolve) => {
                        // As FileDownloader adds it
                        const iframe = document.createElement("iframe");
                        iframe.id = "test-sandbox";
                        iframe.setAttribute("sandbox", "allow-scripts allow-downloads");
                        iframe.onload = () => {
                            // As FileDownloader hands it a file, without downloading it straight away
                            iframe.contentWindow!.postMessage(
                                {
                                    blob: new Blob(["hello"]),
                                    download: "hello.txt",
                                    textContent: "hello.txt",
                                    imgSrc: "",
                                    style: "",
                                },
                                "*",
                            );
                            resolve();
                        };
                        iframe.src = "usercontent/";
                        document.body.appendChild(iframe);
                    }),
            );

            const link = page.frameLocator("#test-sandbox").getByRole("link", { name: "hello.txt" });
            await expect(link).toHaveAttribute("download", "hello.txt");
            await expect(link).toHaveAttribute("href", /^blob:/);
        });

        test("the PDF viewer sandbox lays out the PDF it is given", async ({ page }) => {
            const pdf = await readSampleFile("one-page.pdf", null);
            await page.goto("/");

            // As PdfViewer does: the sandbox announces itself with a port, which the app sends the document over
            const loaded = await page.evaluate(
                (pdf) =>
                    new Promise<unknown>((resolve) => {
                        const iframe = document.createElement("iframe");
                        iframe.id = "test-sandbox";
                        iframe.setAttribute("sandbox", "allow-scripts allow-popups");
                        // On screen, and about the size of the right panel, which PdfViewer shows it in: browsers hold
                        // back drawing in iframes out of sight, which pdf.js waits for
                        iframe.style.cssText =
                            "position: fixed; inset: 0 auto auto 0; width: 400px; height: 600px; z-index: 1";
                        window.addEventListener("message", (event) => {
                            if (event.source !== iframe.contentWindow || event.data?.type !== "ready") return;
                            const port = event.ports[0];
                            port.onmessage = (message) => {
                                if (message.data.type === "loaded" || message.data.type === "error") {
                                    resolve(message.data);
                                }
                            };
                            const data = new Uint8Array(pdf).buffer;
                            port.postMessage({ type: "load", data }, [data]);
                        });
                        iframe.src = "usercontent/pdf/";
                        document.body.appendChild(iframe);
                    }),
                [...pdf],
            );

            expect(loaded).toEqual({ type: "loaded", pageCount: 1, page: 1 });
            await expect(page.frameLocator("#test-sandbox").getByText("Hello from Element")).toBeVisible();
        });
    });
});
