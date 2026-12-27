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
        const file = (url: string): Record<string, unknown> => ({ url, key: {}, iv: "", hashes: {}, v: "v2" });
        const gallery = new MatrixEvent({
            type: "m.room.message",
            event_id: "$gallery",
            room_id: room.roomId,
            sender: "@alice:example.org",
            origin_server_ts: 1,
            content: {
                msgtype: "m.gallery",
                body: "",
                itemtypes: [
                    {
                        itemtype: "m.image",
                        body: "a.png",
                        file: file("mxc://example.org/a"),
                        info: { mimetype: "image/png" },
                    },
                    {
                        itemtype: "m.image",
                        body: "b.png",
                        file: file("mxc://example.org/b"),
                        info: { mimetype: "image/png" },
                    },
                ],
            },
        });
        vi.spyOn(gallery, "isEncrypted").mockReturnValue(true);

        class TestExporter extends JSONExporter {
            public addFilesOf(event: MatrixEvent): Promise<Map<string, string>> {
                return this.addGalleryFiles(event);
            }
            public get addedFiles(): typeof this.files {
                return this.files;
            }
        }
        const exporter = new TestExporter(
            room,
            ExportType.Timeline,
            { attachmentsIncluded: true, maxSize: 50000000 },
            () => {},
        );

        const paths = await exporter.addFilesOf(gallery);

        expect(decryptFile).toHaveBeenCalledTimes(2);
        expect([...paths.keys()]).toEqual(["mxc://example.org/a", "mxc://example.org/b"]);
        expect(new Set(paths.values()).size).toBe(2);
        expect(await Promise.all(exporter.addedFiles.map((f) => f.blob.text()))).toEqual([
            "decrypted mxc://example.org/a",
            "decrypted mxc://example.org/b",
        ]);
    });
});
