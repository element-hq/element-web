/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestClient, mkStubRoom, REPEATABLE_DATE } from "test-utils";

import { MatrixEvent } from "matrix-js-sdk/src/matrix";

import { ExportType, type IExportOptions } from "./exportUtils";
import JSONExporter from "./JSONExport";
import { type GalleryItemAttachment } from "./Exporter";
import * as DecryptFile from "../DecryptFile";

describe("JSONExport", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(REPEATABLE_DATE);
    });

    it("should have an Element-branded destination file name", () => {
        const roomName = "My / Test / Room: Welcome";
        const client = createTestClient();
        const stubOptions: IExportOptions = {
            attachmentsIncluded: false,
            maxSize: 50000000,
        };
        const stubRoom = mkStubRoom("!myroom:example.org", roomName, client);
        const exporter = new JSONExporter(stubRoom, ExportType.Timeline, stubOptions, () => {});

        expect(exporter.destinationFileName).toMatchSnapshot();
    });

    it("decrypts and adds the media of each item of an encrypted gallery", async () => {
        const client = createTestClient();
        const room = mkStubRoom("!myroom:example.org", "Room", client);
        const decryptFile = vi
            .spyOn(DecryptFile, "decryptFile")
            .mockImplementation(async (file) => new Blob([`decrypted ${file?.url}`]));
        const gallery = mkEncryptedGallery(room.roomId, ["a", "b"]);
        const exporter = new GalleryTestExporter(
            room,
            ExportType.Timeline,
            { attachmentsIncluded: true, maxSize: 50000000 },
            () => {},
        );

        const attachments = await exporter.addFilesOf(gallery);

        expect(decryptFile).toHaveBeenCalledTimes(2);
        const results = attachments.map(({ result }) => result);
        expect(results).toEqual([
            { status: "added", filePath: expect.any(String), mxc: "mxc://example.org/a" },
            { status: "added", filePath: expect.any(String), mxc: "mxc://example.org/b" },
        ]);
        expect(new Set(results.map((result) => result.status === "added" && result.filePath)).size).toBe(2);
        expect(await Promise.all(exporter.addedFiles.map((f) => f.blob.text()))).toEqual([
            "decrypted mxc://example.org/a",
            "decrypted mxc://example.org/b",
        ]);
    });

    it("reports the URI the media of a gallery item was fetched from", async () => {
        const client = createTestClient();
        const room = mkStubRoom("!myroom:example.org", "Room", client);
        vi.spyOn(DecryptFile, "decryptFile").mockResolvedValue(new Blob(["data"]));
        const gallery = mkEncryptedGallery(room.roomId, ["a"]);
        // An encrypted item is fetched from its file, whatever else it says
        gallery.getContent().itemtypes[0].url = "mxc://example.org/other";
        const exporter = new GalleryTestExporter(
            room,
            ExportType.Timeline,
            { attachmentsIncluded: true, maxSize: 50000000 },
            () => {},
        );

        const [{ result }] = await exporter.addFilesOf(gallery);

        expect(result).toMatchObject({ status: "added", mxc: "mxc://example.org/a" });
    });

    it("tells which gallery items were left out for their size or failed", async () => {
        const client = createTestClient();
        const room = mkStubRoom("!myroom:example.org", "Room", client);
        vi.spyOn(DecryptFile, "decryptFile").mockImplementation(async (file) => {
            if (file?.url === "mxc://example.org/broken") throw new Error("Cannot decrypt");
            // The big one would fill the export exactly, together with the first one
            return new Blob([file?.url === "mxc://example.org/big" ? "x".repeat(1024 * 1024 - 5) : "small"]);
        });
        const exporter = new GalleryTestExporter(
            room,
            ExportType.Timeline,
            // Like other attachments in JSON, a file that would reach the maximum size is too large
            { attachmentsIncluded: true, maxSize: 1024 * 1024 },
            () => {},
        );

        const attachments = await exporter.addFilesOf(mkEncryptedGallery(room.roomId, ["a", "big", "broken", "b"]));

        expect(attachments.map(({ result }) => result.status)).toEqual(["added", "too_large", "failed", "added"]);
        expect(exporter.addedFiles).toHaveLength(2);
    });

    it("stops fetching the media of gallery items once the export is cancelled", async () => {
        const client = createTestClient();
        const room = mkStubRoom("!myroom:example.org", "Room", client);
        const exporter = new GalleryTestExporter(
            room,
            ExportType.Timeline,
            { attachmentsIncluded: true, maxSize: 50000000 },
            () => {},
        );
        const decryptFile = vi.spyOn(DecryptFile, "decryptFile").mockImplementation(async () => {
            // The user cancels while the first item downloads
            await exporter.cancelExport();
            return new Blob(["data"]);
        });
        const gallery = mkEncryptedGallery(room.roomId, ["a", "b", "c"]);

        await exporter.addFilesOf(gallery);

        expect(decryptFile).toHaveBeenCalledTimes(1);
    });
});

function mkEncryptedGallery(roomId: string, names: string[]): MatrixEvent {
    const gallery = new MatrixEvent({
        type: "m.room.message",
        event_id: "$gallery",
        room_id: roomId,
        sender: "@alice:example.org",
        origin_server_ts: 1,
        content: {
            msgtype: "m.gallery",
            body: "",
            itemtypes: names.map((name) => ({
                itemtype: "m.image",
                body: `${name}.png`,
                file: { url: `mxc://example.org/${name}`, key: {}, iv: "", hashes: {}, v: "v2" },
                info: { mimetype: "image/png" },
            })),
        },
    });
    vi.spyOn(gallery, "isEncrypted").mockReturnValue(true);
    return gallery;
}

/** Exposes the gallery handling of the exporter. */
class GalleryTestExporter extends JSONExporter {
    public addFilesOf(event: MatrixEvent): Promise<GalleryItemAttachment[]> {
        return this.addGalleryFiles(event);
    }
    public get addedFiles(): typeof this.files {
        return this.files;
    }
}
