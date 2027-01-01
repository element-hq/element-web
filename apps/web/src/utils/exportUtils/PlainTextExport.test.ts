/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";
import { createTestClient, mkStubRoom, REPEATABLE_DATE } from "test-utils";

import { ExportType, type IExportOptions } from "./exportUtils";
import PlainTextExporter from "./PlainTextExport";
import SettingsStore from "../../settings/SettingsStore";

class TestablePlainTextExporter extends PlainTextExporter {
    public async testCreateOutput(events: MatrixEvent[]): Promise<string> {
        return this.createOutput(events);
    }
}

describe("PlainTextExport", () => {
    let stubOptions: IExportOptions;
    let stubRoom: Room;
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(REPEATABLE_DATE);
        const roomName = "My / Test / Room: Welcome";
        const client = createTestClient();
        stubOptions = {
            attachmentsIncluded: false,
            maxSize: 50000000,
        };
        stubRoom = mkStubRoom("!myroom:example.org", roomName, client);
    });

    it("should have an Element-branded destination file name", () => {
        const exporter = new PlainTextExporter(stubRoom, ExportType.Timeline, stubOptions, () => {});

        expect(exporter.destinationFileName).toMatchSnapshot();
    });

    it.each([
        [24, false, "Fri, Apr 16, 2021, 17:20:00 - @alice:example.com: Hello, world!\n"],
        [12, true, "Fri, Apr 16, 2021, 5:20:00 PM - @alice:example.com: Hello, world!\n"],
    ])("should return text with %i hr time format", async (hour: number, setting: boolean, expectedMessage: string) => {
        vi.spyOn(SettingsStore, "getValue").mockImplementation((settingName: string): any =>
            settingName === "showTwelveHourTimestamps" ? setting : undefined,
        );
        const events: MatrixEvent[] = [
            new MatrixEvent({
                type: "m.room.message",
                content: {
                    body: "Hello, world!",
                },
                sender: "@alice:example.com",
                origin_server_ts: 1618593600000,
            }),
        ];
        const exporter = new TestablePlainTextExporter(stubRoom, ExportType.Timeline, stubOptions, () => {});
        const output = await exporter.testCreateOutput(events);
        expect(output).toBe(expectedMessage);
    });

    it("notes what became of the media of each gallery item", async () => {
        vi.spyOn(SettingsStore, "getValue").mockReturnValue(null);
        const exporter = new TestablePlainTextExporter(
            stubRoom,
            ExportType.Timeline,
            { attachmentsIncluded: true, maxSize: 1024 * 1024 },
            () => {},
        );
        vi.spyOn(
            exporter as unknown as { getMediaBlob(event: MatrixEvent): Promise<Blob> },
            "getMediaBlob",
        ).mockImplementation(async (event) => {
            const name = event.getContent().body;
            if (name === "broken.png") throw new Error("Unable to fetch file");
            return new Blob([name === "big.png" ? "x".repeat(1024 * 1024) : "small"]);
        });
        const item = (name: string): Record<string, unknown> => ({
            itemtype: "m.image",
            body: name,
            url: `mxc://example.org/${name}`,
        });
        const gallery = new MatrixEvent({
            type: "m.room.message",
            event_id: "$gallery",
            room_id: stubRoom.roomId,
            sender: "@alice:example.com",
            origin_server_ts: 1618593600000,
            content: {
                msgtype: "dm.filament.gallery",
                body: "Weekend",
                itemtypes: [item("a.png"), item("big.png"), item("broken.png")],
            },
        });

        const output = await exporter.testCreateOutput([gallery]);

        expect(output).toContain(
            "Weekend (a.png: File Attached) (big.png: Media omitted - file size limit exceeded)" +
                " (broken.png: Error fetching file)",
        );
    });
});
