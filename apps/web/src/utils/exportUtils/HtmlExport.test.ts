/*
Copyright 2024 New Vector Ltd.
Copyright 2022, 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom
// @vitest-environment-options {"settings": {"disableCSSFileLoading": true, "handleDisabledFileLoadingAsSuccess": true}}

import {
    EventTimeline,
    type EventTimelineSet,
    EventType,
    type IRoomEvent,
    type IStateEvent,
    type MatrixClient,
    MatrixEvent,
    MsgType,
    Relations,
    RelationType,
    Room,
    RoomMember,
    RoomState,
} from "matrix-js-sdk/src/matrix";
import fetchMock from "@fetch-mock/vitest";
import escapeHtml from "escape-html";
import { type RelationsContainer } from "matrix-js-sdk/src/models/relations-container";
import { beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import { filterConsole, mkReaction, mkStubRoom, REPEATABLE_DATE, stubClient, TestSDKContext } from "test-utils";

import { ExportType, type IExportOptions } from "./exportUtils";
import SdkConfig from "../../SdkConfig";
import HTMLExporter from "./HtmlExport";
import { type GalleryItemAttachment } from "./Exporter";
import DMRoomMap from "../DMRoomMap";
import { mediaFromMxc } from "../../customisations/Media";
import SettingsStore from "../../settings/SettingsStore";
import { SDKContextClass } from "../../contexts/SDKContextClass";

vi.mock("jszip");
vi.mock("../../settings/SettingsStore");

const EVENT_MESSAGE: IRoomEvent = {
    event_id: "$1",
    type: EventType.RoomMessage,
    sender: "@bob:example.com",
    origin_server_ts: 0,
    content: {
        msgtype: "m.text",
        body: "Message",
        avatar_url: "mxc://example.org/avatar.bmp",
    },
};

const EVENT_JOIN_RULES: IStateEvent = {
    event_id: "$3",
    type: EventType.RoomJoinRules,
    sender: "@bob:example.com",
    origin_server_ts: 0,
    state_key: "",
    content: {
        join_rule: "restricted",
    },
};

const EVENT_ATTACHMENT: IRoomEvent = {
    event_id: "$2",
    type: EventType.RoomMessage,
    sender: "@alice:example.com",
    origin_server_ts: 1,
    content: {
        msgtype: MsgType.File,
        body: "hello.txt",
        filename: "hello.txt",
        url: "mxc://example.org/test-id",
    },
};

const EVENT_ATTACHMENT_MALFORMED: IRoomEvent = {
    event_id: "$2",
    type: EventType.RoomMessage,
    sender: "@alice:example.com",
    origin_server_ts: 1,
    content: {
        msgtype: MsgType.File,
        body: "hello.txt",
        file: {
            url: undefined,
        },
    },
};

const EVENT_MENTION: IRoomEvent = {
    event_id: "$4",
    type: EventType.RoomMessage,
    sender: "@bob:example.com",
    origin_server_ts: 0,
    content: {
        "msgtype": "m.text",
        "body": "Message Alex",
        "format": "org.matrix.custom.html",
        "formatted_body": 'Message <a href="https://matrix.to/#/@alex:example.org">@alex:example.org</a>',
        "m.mentions": { user_ids: ["@alex:example.org"] },
    },
};

describe("HTMLExport", () => {
    let client: Mocked<MatrixClient>;
    let room: Room;
    let sdkContext: TestSDKContext;

    filterConsole(
        "Starting export",
        "events in", // Fetched # events in # seconds
        "events so far",
        "Export successful!",
        "does not have an m.room.create event",
        "Creating HTML",
        "Generating a ZIP",
        "Cleaning up",
    );

    beforeEach(async () => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(REPEATABLE_DATE);

        // jsdom had a global stub for these; happy-dom does not, and the automocked "jszip" module
        // makes `zip.generateAsync()` resolve to `undefined`, which `file-saver`'s `saveAs` then
        // passes straight to `URL.createObjectURL`.
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

        client = stubClient() as Mocked<MatrixClient>;
        sdkContext = new TestSDKContext();
        // @ts-ignore HTMLExport uses SDKContext in the constructor
        SDKContextClass.instance = sdkContext;
        sdkContext._client = client;
        DMRoomMap.makeShared(client);

        room = new Room("!myroom:example.org", client, "@me:example.org");
        client.getRoom.mockReturnValue(room);

        // Set up a default mock that uses the actual SettingsStore implementation
        const actualSettingsStore = (
            await vi.importActual<typeof import("../../settings/SettingsStore")>("../../settings/SettingsStore")
        ).default;
        vi.mocked(SettingsStore).getValue.mockImplementation((name: any, roomId?: any, excludeDefault?: any): any => {
            // Default to the real implementation
            return actualSettingsStore.getValue(name, roomId, excludeDefault);
        });
    });

    function mockMessages(...events: IRoomEvent[]): void {
        client.createMessagesRequest.mockImplementation((_roomId, fromStr, limit = 30) => {
            const from = fromStr === null ? 0 : parseInt(fromStr);
            const chunk = events.slice(from, limit);
            return Promise.resolve({
                chunk,
                start: from.toString(),
                end: (from + limit).toString(),
            });
        });
    }

    /** Retrieve a map of files within the zip. */
    function getFiles(exporter: HTMLExporter): { [filename: string]: Blob } {
        //@ts-ignore private access
        const files = exporter.files;
        return files.reduce((d, f) => ({ ...d, [f.name]: f.blob }), {});
    }

    function getMessageFile(exporter: HTMLExporter): Blob {
        const files = getFiles(exporter);
        return files["messages.html"]!;
    }

    /** set a mock fetch response for an MXC */
    function mockMxc(mxc: string, body: string) {
        const media = mediaFromMxc(mxc, client);
        fetchMock.get(media.srcHttp!, body);
        // Room and user avatars are fetched as thumbnails.
        fetchMock.get(media.getThumbnailOfSourceHttp(32, 32, "crop")!, body);
        fetchMock.get(media.getThumbnailOfSourceHttp(30, 30, "crop")!, body);
    }

    async function mockReactionForMessage(message: IRoomEvent): Promise<MatrixEvent> {
        const firstMessage = new MatrixEvent(message);
        const reaction = mkReaction(firstMessage);

        const relationsContainer = {
            getRelations: vi.fn(),
            getChildEventsForEvent: vi.fn(),
        } as unknown as RelationsContainer;
        const relations = new Relations(RelationType.Annotation, EventType.Reaction, client);
        await relations.addEvent(reaction);
        relationsContainer.getChildEventsForEvent = vi
            .fn()
            .mockImplementation(
                (eventId: string, relationType: RelationType | string, eventType: EventType | string) => {
                    if (eventId === firstMessage.getId()) {
                        return relations;
                    }
                },
            );

        const timelineSet = {
            relations: relationsContainer,
            getLiveTimeline: () => timeline,
        } as unknown as EventTimelineSet;
        const timeline = new EventTimeline(timelineSet);
        room.getUnfilteredTimelineSet = vi.fn().mockReturnValue(timelineSet);
        return reaction;
    }

    it("should throw when created with invalid config for LastNMessages", async () => {
        expect(
            () =>
                new HTMLExporter(
                    room,
                    ExportType.LastNMessages,
                    {
                        attachmentsIncluded: false,
                        maxSize: 1_024 * 1_024,
                        numberOfMessages: undefined,
                    },
                    () => {},
                ),
        ).toThrow("Invalid export options");
    });

    it("should have an SDK-branded destination file name", () => {
        const roomName = "My / Test / Room: Welcome";
        const stubOptions: IExportOptions = {
            attachmentsIncluded: false,
            maxSize: 50000000,
            numberOfMessages: 40,
        };
        const stubRoom = mkStubRoom("!myroom:example.org", roomName, client);
        const exporter = new HTMLExporter(stubRoom, ExportType.LastNMessages, stubOptions, () => {});

        expect(exporter.destinationFileName).toMatchSnapshot();

        SdkConfig.put({ brand: "BrandedChat/WithSlashes/ForFun" });

        expect(exporter.destinationFileName).toMatchSnapshot();
    });

    it("should export", async () => {
        const events = [...Array(50)].map<IRoomEvent>((_, i) => ({
            event_id: `${i}`,
            type: EventType.RoomMessage,
            sender: `@user${i}:example.com`,
            origin_server_ts: 5_000 + i * 1000,
            content: {
                msgtype: "m.text",
                body: `Message #${i}`,
            },
        }));
        await mockReactionForMessage(events[0]);
        mockMessages(...events);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: events.length,
            },
            () => {},
        );

        await exporter.export();

        const file = getMessageFile(exporter);
        expect(await file.text()).toMatchSnapshot();
    }, 10000);

    it("should include the room's avatar", async () => {
        mockMessages(EVENT_MESSAGE);

        const mxc = "mxc://www.example.com/nice-room";
        const avatar = "011011000110111101101100";
        vi.spyOn(room, "getMxcAvatarUrl").mockReturnValue(mxc);
        mockMxc(mxc, avatar);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const files = getFiles(exporter);
        expect(await files["room.png"]!.text()).toBe(avatar);
    });

    it("should include the creation event", async () => {
        const creator = "@bob:example.com";
        mockMessages(EVENT_MESSAGE);
        room.currentState.setStateEvents([
            new MatrixEvent({
                type: EventType.RoomCreate,
                event_id: "$00001",
                room_id: room.roomId,
                sender: creator,
                origin_server_ts: 0,
                content: {},
                state_key: "",
            }),
        ]);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        expect(await getMessageFile(exporter).text()).toContain(`${creator} created this room.`);
    });

    it("should include the topic", async () => {
        const topic = ":^-) (-^:";
        mockMessages(EVENT_MESSAGE);
        room.currentState.setStateEvents([
            new MatrixEvent({
                type: EventType.RoomTopic,
                event_id: "$00001",
                room_id: room.roomId,
                sender: "@alice:example.com",
                origin_server_ts: 0,
                content: { topic },
                state_key: "",
            }),
        ]);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        expect(await getMessageFile(exporter).text()).toContain(`Topic: ${topic}`);
    });

    it("should include avatars", async () => {
        mockMessages(EVENT_MESSAGE);

        vi.spyOn(RoomMember.prototype, "getMxcAvatarUrl").mockReturnValue("mxc://example.org/avatar");

        const avatarContent = "this is a bitmap all the pixels are red :^-)";
        mockMxc("mxc://example.org/avatar", avatarContent);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        // Ensure that the avatar is present
        const files = getFiles(exporter);
        const file = files["users/@bob-example.com.png"];
        expect(file).not.toBeUndefined();

        // Ensure it has the expected content
        expect(await file.text()).toBe(avatarContent);
    });

    it("should escape the user ID in avatar file paths", async () => {
        const userId = '@alice"><img src=x onerror=alert(1)/>:example.com';
        mockMessages({ ...EVENT_MESSAGE, sender: userId });

        vi.spyOn(RoomMember.prototype, "getMxcAvatarUrl").mockReturnValue("mxc://example.org/avatar");
        mockMxc("mxc://example.org/avatar", "an avatar");

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const path = `users/${userId.replace(/:/g, "-").replace(/\//g, "-")}.png`;
        expect(Object.keys(getFiles(exporter))).toContain(escapeHtml(path));

        // Unescaped, the `"` would close the `src` attribute and the `<img>` would become a real element.
        const html = await getMessageFile(exporter).text();
        expect(html).toContain(escapeHtml(path));
        expect(html).not.toContain(path);
    });

    it("should handle when an event has no sender", async () => {
        const EVENT_MESSAGE_NO_SENDER: IRoomEvent = {
            event_id: "$1",
            type: EventType.RoomMessage,
            sender: "",
            origin_server_ts: 0,
            content: {
                msgtype: "m.text",
                body: "Message with no sender",
            },
        };
        mockMessages(EVENT_MESSAGE_NO_SENDER);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const file = getMessageFile(exporter);
        expect(await file.text()).toContain(EVENT_MESSAGE_NO_SENDER.content.body);
    });

    it("should handle when events sender cannot be found in room state", async () => {
        mockMessages(EVENT_MESSAGE);

        vi.spyOn(RoomState.prototype, "getSentinelMember").mockReturnValue(null);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const file = getMessageFile(exporter);
        expect(await file.text()).toContain(EVENT_MESSAGE.content.body);
    });

    it("should include attachments", async () => {
        mockMessages(EVENT_MESSAGE, EVENT_ATTACHMENT);
        const attachmentBody = "Lorem ipsum dolor sit amet";

        mockMxc("mxc://example.org/test-id", attachmentBody);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: true,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        // Ensure that the attachment is present
        const files = getFiles(exporter);
        const file = files[Object.keys(files).find((k) => k.endsWith(".txt"))!];
        expect(file).not.toBeUndefined();

        // Ensure that the attachment has the expected content
        const text = await file.text();
        expect(text).toBe(attachmentBody);
    });

    it("should include the media of each gallery item and link to it", async () => {
        const gallery: IRoomEvent = {
            event_id: "$3",
            type: EventType.RoomMessage,
            sender: "@alice:example.com",
            origin_server_ts: 1,
            content: {
                msgtype: "dm.filament.gallery",
                body: "Weekend",
                itemtypes: [
                    { itemtype: "m.file", body: "one.txt", filename: "one.txt", url: "mxc://example.org/one" },
                    { itemtype: "m.file", body: "two.txt", filename: "two.txt", url: "mxc://example.org/two" },
                ],
            },
        };
        mockMessages(EVENT_MESSAGE, gallery);
        mockMxc("mxc://example.org/one", "first file");
        mockMxc("mxc://example.org/two", "second file");

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: true,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const files = getFiles(exporter);
        const paths = Object.keys(files).filter((k) => k.startsWith("files/"));
        expect(paths).toHaveLength(2);
        expect(await Promise.all(paths.map((path) => files[path].text()))).toEqual(["first file", "second file"]);

        // The page links to the files in the export rather than to the server
        const html = await getMessageFile(exporter).text();
        expect(html).toContain("Weekend");
        for (const path of paths) expect(html).toContain(path);
        expect(html).not.toContain("mxc://example.org/one");
        expect(html).not.toContain("mxc://example.org/two");
    });

    it("should show why a gallery item was left out in its place", async () => {
        const gallery: IRoomEvent = {
            event_id: "$3",
            type: EventType.RoomMessage,
            sender: "@alice:example.com",
            origin_server_ts: 1,
            content: {
                msgtype: "dm.filament.gallery",
                body: "Weekend",
                itemtypes: [
                    { itemtype: "m.file", body: "one.txt", filename: "one.txt", url: "mxc://example.org/one" },
                    { itemtype: "m.file", body: "big.txt", filename: "big.txt", url: "mxc://example.org/big" },
                    { itemtype: "m.file", body: "lost.txt", filename: "lost.txt", url: "mxc://example.org/lost" },
                ],
            },
        };
        mockMessages(EVENT_MESSAGE, gallery);
        mockMxc("mxc://example.org/one", "first file");
        mockMxc("mxc://example.org/big", "x".repeat(1024 * 1024));
        fetchMock.get(mediaFromMxc("mxc://example.org/lost", client).srcHttp!, { throws: new Error("Network error") });

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            { attachmentsIncluded: true, maxSize: 1024 * 1024, numberOfMessages: 40 },
            () => {},
        );
        await exporter.export();

        expect(Object.keys(getFiles(exporter)).filter((k) => k.startsWith("files/"))).toHaveLength(1);
        const template = document.createElement("template");
        template.innerHTML = await getMessageFile(exporter).text();
        const items = [...template.content.querySelectorAll(".mx_MGalleryBody > ul > li")];
        expect(items.map((li) => li.querySelector("em")?.textContent ?? "added")).toEqual([
            "added",
            "Media omitted - file size limit exceeded",
            "Error fetching file",
        ]);
        expect(template.innerHTML).not.toContain("mxc://example.org/big");
        expect(template.innerHTML).not.toContain("mxc://example.org/lost");
    });

    describe("linkGalleryFiles", () => {
        class GalleryTestExporter extends HTMLExporter {
            public link(markup: string, attachments: GalleryItemAttachment[]): string {
                return this.linkGalleryFiles(markup, attachments);
            }
        }
        const item = new MatrixEvent({ type: "m.room.message", content: {} });
        const added = (mxc: string, filePath: string): GalleryItemAttachment => ({
            item,
            result: { status: "added", filePath, mxc },
        });
        const markup =
            '<div><img src="mxc://example.org/a" alt="x&quot;y"><a href="mxc://example.org/a">a.png</a>' +
            '<span>mxc://example.org/a "quoted"</span></div>';

        const mkExporter = (): GalleryTestExporter =>
            new GalleryTestExporter(
                room,
                ExportType.Timeline,
                { attachmentsIncluded: true, maxSize: 1024 * 1024 },
                () => {},
            );

        it("points the media attributes at the file, and leaves the text alone", () => {
            const html = mkExporter().link(markup, [added("mxc://example.org/a", "images/a.png")]);

            const template = document.createElement("template");
            template.innerHTML = html;
            expect(template.content.querySelector("img")?.getAttribute("src")).toBe("images/a.png");
            expect(template.content.querySelector("img")?.getAttribute("alt")).toBe('x"y');
            expect(template.content.querySelector("a")?.getAttribute("href")).toBe("images/a.png");
            expect(template.content.querySelector("span")?.textContent).toBe('mxc://example.org/a "quoted"');
        });

        it.each(['"', "mxc://example.org/a?x=1", "mxc://example.org/", "https://example.org/a", "x"])(
            "ignores the media URI %s, which is not a well-formed MXC URI",
            (mxc) => {
                expect(mkExporter().link(markup, [added(mxc, "images/a.png")])).toBe(markup);
            },
        );
    });

    it("should escape HTML in attachment filenames", async () => {
        const filename = 'hello.txt"><img src=x onerror=alert(1)/>';
        mockMessages({ ...EVENT_ATTACHMENT, content: { ...EVENT_ATTACHMENT.content, filename } });
        mockMxc("mxc://example.org/test-id", "Lorem ipsum dolor sit amet");

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: true,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const path = `files/2${filename.slice(filename.lastIndexOf("."))}`;
        expect(Object.keys(getFiles(exporter))).toContain(escapeHtml(path));
        expect(await getMessageFile(exporter).text()).not.toContain(path);
    });

    it("should handle attachments with identical names and dates", async () => {
        mockMessages(EVENT_MESSAGE, EVENT_ATTACHMENT, EVENT_ATTACHMENT);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: true,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const files = getFiles(exporter);

        // There should be 5 files: 2 attachments, 1 html file, 1 css file and 1 js file
        expect(Object.keys(files)).toHaveLength(5);

        // Ensure that the attachment is present
        const file = files[Object.keys(files).find((k) => k.endsWith(".txt"))!];
        expect(file).not.toBeUndefined();

        // Ensure that the duplicate attachment has been uniquely named
        const duplicateFile = files[Object.keys(files).find((k) => k.endsWith("(1).txt"))!];
        expect(duplicateFile).not.toBeUndefined();
    });

    it("should handle when attachment cannot be fetched", async () => {
        mockMessages(EVENT_MESSAGE, EVENT_ATTACHMENT_MALFORMED, EVENT_ATTACHMENT);
        const attachmentBody = "Lorem ipsum dolor sit amet";

        mockMxc("mxc://example.org/test-id", attachmentBody);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: true,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        // good attachment present
        const files = getFiles(exporter);
        const file = files[Object.keys(files).find((k) => k.endsWith(".txt"))!];
        expect(file).not.toBeUndefined();

        // Ensure that the attachment has the expected content
        const text = await file.text();
        expect(text).toBe(attachmentBody);

        // messages export still successful
        const messagesFile = getMessageFile(exporter);
        expect(await messagesFile.text()).toBeTruthy();
    });

    it("should handle when attachment srcHttp is falsy", async () => {
        mockMessages(EVENT_MESSAGE, EVENT_ATTACHMENT);
        const attachmentBody = "Lorem ipsum dolor sit amet";

        mockMxc("mxc://example.org/test-id", attachmentBody);

        vi.spyOn(client, "mxcUrlToHttp").mockReturnValue(null);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: true,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        // attachment not present
        const files = getFiles(exporter);
        const file = files[Object.keys(files).find((k) => k.endsWith(".txt"))!];
        expect(file).toBeUndefined();

        // messages export still successful
        const messagesFile = getMessageFile(exporter);
        expect(await messagesFile.text()).toBeTruthy();
    });

    it("should omit attachments", async () => {
        mockMessages(EVENT_MESSAGE, EVENT_ATTACHMENT);

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        // Ensure that the attachment is present
        const files = getFiles(exporter);
        for (const fileName of Object.keys(files)) {
            expect(fileName).not.toMatch(/^files\/hello/);
        }
    });

    it("should add link to next and previous file", async () => {
        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 5000,
            },
            () => {},
        );

        // test link to the first page
        //@ts-ignore private access
        let result = await exporter.wrapHTML("", 0, 3);
        expect(result).not.toContain("Previous group of messages");
        expect(result).toContain(
            '<div style="text-align:center;margin:10px"><a href="./messages2.html" style="font-weight:bold">Next group of messages</a></div>',
        );

        // test link for a middle page
        //@ts-ignore private access
        result = await exporter.wrapHTML("", 1, 3);
        expect(result).toContain(
            '<div style="text-align:center"><a href="./messages.html" style="font-weight:bold">Previous group of messages</a></div>',
        );
        expect(result).toContain(
            '<div style="text-align:center;margin:10px"><a href="./messages3.html" style="font-weight:bold">Next group of messages</a></div>',
        );

        // test link for last page
        //@ts-ignore private access
        result = await exporter.wrapHTML("", 2, 3);
        expect(result).toContain(
            '<div style="text-align:center"><a href="./messages2.html" style="font-weight:bold">Previous group of messages</a></div>',
        );
        expect(result).not.toContain("Next group of messages");
    });

    it("should not leak javascript from room names or topics", async () => {
        const name = "<svg onload=alert(3)>";
        const topic = "<svg onload=alert(5)>";
        mockMessages(EVENT_MESSAGE);
        room.currentState.setStateEvents([
            new MatrixEvent({
                type: EventType.RoomName,
                event_id: "$00001",
                room_id: room.roomId,
                sender: "@alice:example.com",
                origin_server_ts: 0,
                content: { name },
                state_key: "",
            }),
            new MatrixEvent({
                type: EventType.RoomTopic,
                event_id: "$00002",
                room_id: room.roomId,
                sender: "@alice:example.com",
                origin_server_ts: 1,
                content: { topic },
                state_key: "",
            }),
        ]);
        room.recalculate();

        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();
        const html = await getMessageFile(exporter).text();

        expect(html).not.toContain(name);
        expect(html).toContain(escapeHtml(name));
        expect(html).not.toContain(topic);
        expect(html).toContain(`Topic: ${escapeHtml(topic)}`);
    });

    it("should not make /messages requests when exporting 'Current Timeline'", async () => {
        client.createMessagesRequest.mockRejectedValue(new Error("Should never be called"));
        await room.addLiveEvents(
            [
                new MatrixEvent({
                    event_id: `$eventId`,
                    type: EventType.RoomMessage,
                    sender: client.getSafeUserId(),
                    origin_server_ts: 123456789,
                    content: {
                        msgtype: "m.text",
                        body: `testing testing`,
                    },
                }),
            ],
            { addToState: true },
        );

        const exporter = new HTMLExporter(
            room,
            ExportType.Timeline,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
            },
            () => {},
        );

        await exporter.export();

        const file = getMessageFile(exporter);
        expect(await file.text()).toContain("testing testing");
        expect(client.createMessagesRequest).not.toHaveBeenCalled();
    });

    it("should include reactions", async () => {
        const reaction = await mockReactionForMessage(EVENT_MESSAGE);
        mockMessages(EVENT_MESSAGE);
        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const file = getMessageFile(exporter);
        expect(await file.text()).toContain(reaction.getContent()["m.relates_to"]?.key);
    });

    it("should not crash when jump to date flag is enabled", async () => {
        // Override just the feature flag for this specific test
        const originalMock = vi.mocked(SettingsStore).getValue.getMockImplementation();

        vi.mocked(SettingsStore).getValue.mockImplementation((name: any, roomId?: any, excludeDefault?: any): any => {
            if (name === "feature_jump_to_date") {
                return true;
            }
            // Fallback to the default mock implementation set in beforeEach
            return originalMock!(name, roomId, excludeDefault);
        });

        mockMessages(EVENT_MESSAGE);
        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const file = getMessageFile(exporter);
        expect(file).not.toBeUndefined();
    });

    it("should not offer to view settings that an export cannot show", async () => {
        mockMessages(EVENT_MESSAGE, EVENT_JOIN_RULES);
        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const html = await getMessageFile(exporter).text();
        expect(html).toContain("changed who can join this room.");
        expect(html).not.toContain("View settings");
    });

    it("should not crash when exporting mentions", async () => {
        mockMessages(EVENT_MESSAGE, EVENT_MENTION);
        const exporter = new HTMLExporter(
            room,
            ExportType.LastNMessages,
            {
                attachmentsIncluded: false,
                maxSize: 1_024 * 1_024,
                numberOfMessages: 40,
            },
            () => {},
        );

        await exporter.export();

        const file = getMessageFile(exporter);
        expect(file).not.toBeUndefined();
    });
});
