/*
Copyright 2026 Element Creations Ltd.
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach, onTestFinished } from "vitest";
import "vitest-canvas-mock";
import {
    type ISendEventResponse,
    type MatrixClient,
    MatrixError,
    RelationType,
    type UploadResponse,
} from "matrix-js-sdk/src/matrix";
import { type ImageInfo } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";
import encrypt, { type IEncryptedFile } from "matrix-encrypt-attachment";
import { createTestClient, mkEvent } from "test-utils";

import ContentMessages, { UploadCanceledError, uploadFile } from "./ContentMessages";
import { clearUploadedMediaCache, queryUploadedMediaCache } from "./utils/UploadedMediaCache";
import { doMaybeLocalRoomAction } from "./utils/local-room";
import { BlurhashEncoder } from "./BlurhashEncoder";
import Modal from "./Modal";
import ErrorDialog from "./components/views/dialogs/ErrorDialog";
import UploadConfirmDialog from "./components/views/dialogs/UploadConfirmDialog";
import UploadFailureDialog from "./components/views/dialogs/UploadFailureDialog";
import { _t } from "./languageHandler";
import { PosthogAnalytics } from "./PosthogAnalytics";
import SettingsStore from "./settings/SettingsStore";
import { SettingLevel } from "./settings/SettingLevel";
import { stripFileMetadata } from "./utils/media/stripFileMetadata";
import { MetadataStripError } from "./utils/media/MetadataStripError";

vi.mock("matrix-encrypt-attachment", () => ({ default: { encryptAttachment: vi.fn().mockResolvedValue({}) } }));

vi.mock("./BlurhashEncoder", () => ({
    BlurhashEncoder: {
        instance: {
            getBlurhash: vi.fn(),
        },
    },
}));

vi.mock("./utils/local-room", () => ({
    doMaybeLocalRoomAction: vi.fn(),
}));

vi.mock("./utils/media/stripFileMetadata", async (importOriginal) => ({
    ...(await importOriginal()),
    // Most tests send placeholder files which are not valid media, so pass them through unchanged.
    stripFileMetadata: vi.fn(async (file: File) => file),
}));

const createElement = document.createElement.bind(document);

vi.stubGlobal("OffscreenCanvas", undefined);

describe("ContentMessages", () => {
    const stickerUrl = "https://example.com/sticker";
    const roomId = "!room:example.com";
    const imageInfo = {} as unknown as ImageInfo;
    const text = "test sticker";
    let client: MatrixClient;
    let contentMessages: ContentMessages;
    let prom: Promise<ISendEventResponse>;

    beforeEach(() => {
        client = createTestClient();
        contentMessages = new ContentMessages();
        prom = Promise.resolve<ISendEventResponse>({ event_id: "$event_id" });
    });

    describe("sendStickerContentToRoom", () => {
        beforeEach(() => {
            vi.mocked(client.sendStickerMessage).mockReturnValue(prom);
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>, client?: MatrixClient) => {
                    return fn(roomId);
                },
            );
        });

        it("should forward the call to doMaybeLocalRoomAction", async () => {
            await contentMessages.sendStickerContentToRoom(stickerUrl, roomId, null, imageInfo, text, client);
            expect(client.sendStickerMessage).toHaveBeenCalledWith(roomId, null, stickerUrl, imageInfo, text);
        });
    });

    describe("sendContentToRoom", () => {
        const roomId = "!roomId:server";
        beforeEach(() => {
            Object.defineProperty(global.Image.prototype, "src", {
                // Define the property setter
                configurable: true,
                set(src) {
                    window.setTimeout(() => this.onload());
                },
            });
            Object.defineProperty(global.Image.prototype, "height", {
                configurable: true,
                get() {
                    return 600;
                },
            });
            Object.defineProperty(global.Image.prototype, "width", {
                configurable: true,
                get() {
                    return 800;
                },
            });
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
            );
            vi.mocked(BlurhashEncoder.instance.getBlurhash).mockResolvedValue("blurhashstring");
        });

        it("should use m.image for image files", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "image/jpeg" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.image",
                }),
            );
        });

        it("should use m.image for PNG files which cannot be parsed but successfully thumbnail", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "image/png" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.image",
                    info: expect.objectContaining({ is_animated: false }),
                }),
            );
        });

        it("should fall back to m.file for invalid image files", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "image/jpeg" });
            vi.mocked(BlurhashEncoder.instance.getBlurhash).mockRejectedValue("NOT_AN_IMAGE");
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.file",
                }),
            );
        });

        it("should fall back to m.file for an image which can't be read", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            // The image fails to load before the check for animation has read the file, which fails as well
            Object.defineProperty(global.Image.prototype, "src", {
                configurable: true,
                set() {
                    window.setTimeout(() => this.onerror(new Event("error")));
                },
            });
            const file = new File(["GIF89a"], "fileName.gif", { type: "image/gif" });
            const unreadable = new DOMException("Gone", "NotReadableError");
            vi.spyOn(file, "arrayBuffer").mockRejectedValue(unreadable);
            const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
            vi.spyOn(logger, "error").mockImplementation(() => {});
            vi.spyOn(console, "warn").mockImplementation(() => {});
            onTestFinished(() => {
                vi.restoreAllMocks();
            });

            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);

            // The failed check was handled, rather than left as an unhandled rejection which would fail this run
            expect(warn).toHaveBeenCalledWith("Failed to check whether the image is animated", unreadable);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({ url: "mxc://server/file", msgtype: "m.file" }),
            );
        });

        it("should use m.video for video files", async () => {
            vi.spyOn(document, "createElement").mockImplementation((tagName) => {
                const element = createElement(tagName);
                if (tagName === "video") {
                    (<HTMLVideoElement>element).load = vi.fn();
                    (<HTMLVideoElement>element).play = () => element.onloadeddata!(new Event("loadeddata"));
                    (<HTMLVideoElement>element).pause = vi.fn();
                    Object.defineProperty(element, "videoHeight", {
                        get() {
                            return 600;
                        },
                    });
                    Object.defineProperty(element, "videoWidth", {
                        get() {
                            return 800;
                        },
                    });
                    Object.defineProperty(element, "duration", {
                        get() {
                            return 123;
                        },
                    });
                }
                return element;
            });

            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "video/mp4" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.video",
                    info: expect.objectContaining({
                        duration: 123000,
                    }),
                }),
            );
        });

        it("should use m.audio for audio files", async () => {
            vi.spyOn(document, "createElement").mockImplementation((tagName) => {
                const element = createElement(tagName);
                if (tagName === "audio") {
                    Object.defineProperty(element, "duration", {
                        get() {
                            return 621;
                        },
                    });
                    Object.defineProperty(element, "src", {
                        set() {
                            element.onloadedmetadata!(new Event("loadedmetadata"));
                        },
                    });
                }
                return element;
            });

            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "audio/mp3" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.audio",
                    info: expect.objectContaining({
                        duration: 621000,
                    }),
                }),
            );
        });

        it("should fall back to m.file for invalid audio files", async () => {
            vi.spyOn(document, "createElement").mockImplementation((tagName) => {
                const element = createElement(tagName);
                if (tagName === "audio") {
                    Object.defineProperty(element, "src", {
                        set() {
                            element.onerror!("fail");
                        },
                    });
                }
                return element;
            });
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "audio/mp3" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.file",
                }),
            );
        });

        it("should default to name 'Attachment' if file doesn't have a name", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "", { type: "text/plain" });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    url: "mxc://server/file",
                    msgtype: "m.file",
                    body: "Attachment",
                }),
            );
        });

        it("should keep RoomUpload's total and loaded values up to date", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "", { type: "text/plain" });
            const prom = contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            const [upload] = contentMessages.getCurrentUploads();

            expect(upload.loaded).toBe(0);
            expect(upload.total).toBe(file.size);
            // The file is read into memory before it is uploaded.
            await vi.waitFor(() => expect(client.uploadContent).toHaveBeenCalled());
            const { progressHandler } = vi.mocked(client.uploadContent).mock.calls[0][1]!;
            progressHandler!({ loaded: 123, total: 1234 });
            expect(upload.loaded).toBe(123);
            expect(upload.total).toBe(1234);
            await prom;
        });

        it("properly handles replies", async () => {
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
            const file = new File([], "fileName", { type: "image/jpeg" });
            const replyToEvent = mkEvent({
                type: "m.room.message",
                user: "@bob:test",
                room: roomId,
                content: {},
                event: true,
            });
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, replyToEvent);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({
                    "url": "mxc://server/file",
                    "msgtype": "m.image",
                    "m.mentions": {
                        user_ids: ["@bob:test"],
                    },
                }),
            );
        });

        it("handles 413 error", async () => {
            vi.mocked(client.uploadContent).mockRejectedValue(
                new MatrixError(
                    {
                        errcode: "M_TOO_LARGE",
                        error: "File size limit exceeded",
                    },
                    413,
                ),
            );
            const file = new File([], "fileName", { type: "image/jpeg" });
            const dialogSpy = vi.spyOn(Modal, "createDialog");
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);
            expect(dialogSpy).toHaveBeenCalledWith(
                ErrorDialog,
                expect.objectContaining({
                    description: _t("upload_failed_size", { fileName: "fileName" }),
                }),
            );
            dialogSpy.mockRestore();
        });
    });

    describe("sendContentToRoom metadata", () => {
        const roomId = "!roomId:server";
        const file = new File(["text with metadata"], "notes.txt", { type: "text/plain" });
        const strippedFile = new File(["text"], "notes.txt", { type: "text/plain" });

        // What is uploaded is an in-memory copy of the file, so compare its contents and name.
        async function expectUploaded(expected: File): Promise<void> {
            const [uploaded, opts] = vi.mocked(client.uploadContent).mock.calls[0];
            await expect((uploaded as Blob).text()).resolves.toBe(await expected.text());
            expect(opts).toEqual(expect.objectContaining({ name: expected.name }));
        }

        beforeEach(() => {
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
            );
            vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
        });

        afterEach(async () => {
            vi.restoreAllMocks();
            vi.mocked(stripFileMetadata).mockReset();
            await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, null);
        });

        it("removes metadata before uploading when the labs feature is enabled", async () => {
            await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, true);
            vi.mocked(stripFileMetadata).mockResolvedValue(strippedFile);

            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);

            expect(stripFileMetadata).toHaveBeenCalledWith(file);
            await expectUploaded(strippedFile);
            expect(client.sendMessage).toHaveBeenCalledWith(
                roomId,
                null,
                expect.objectContaining({ info: expect.objectContaining({ size: strippedFile.size }) }),
            );
        });

        it("uploads the original file when asked not to remove metadata", async () => {
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined, undefined, false);

            expect(stripFileMetadata).not.toHaveBeenCalled();
            await expectUploaded(file);
        });

        it("does not remove metadata when the labs feature is disabled", async () => {
            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined);

            expect(stripFileMetadata).not.toHaveBeenCalled();
        });

        it("does not send the file if its metadata can't be removed", async () => {
            vi.mocked(stripFileMetadata).mockRejectedValue(new MetadataStripError("Not a JPEG"));
            const dialogSpy = vi.spyOn(Modal, "createDialog");

            await contentMessages.sendContentToRoom(file, roomId, undefined, client, undefined, undefined, true);

            expect(client.uploadContent).not.toHaveBeenCalled();
            expect(client.sendMessage).not.toHaveBeenCalled();
            expect(dialogSpy).toHaveBeenCalledWith(
                ErrorDialog,
                expect.objectContaining({
                    description: _t("upload_failed_metadata", {
                        fileName: "notes.txt",
                        option: _t("upload_file|strip_metadata"),
                    }),
                }),
            );
        });
    });

    describe("getCurrentUploads", () => {
        const file1 = new File([], "file1");
        const file2 = new File([], "file2");
        const roomId = "!roomId:server";

        beforeEach(() => {
            vi.mocked(doMaybeLocalRoomAction).mockImplementation(
                <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
            );
        });

        it("should return only uploads for the given relation", async () => {
            const relation = {
                rel_type: RelationType.Thread,
                event_id: "!threadId:server",
            };
            const p1 = contentMessages.sendContentToRoom(file1, roomId, relation, client, undefined);
            const p2 = contentMessages.sendContentToRoom(file2, roomId, undefined, client, undefined);

            const uploads = contentMessages.getCurrentUploads(relation);
            expect(uploads).toHaveLength(1);
            expect(uploads[0].relation).toEqual(relation);
            expect(uploads[0].fileName).toEqual("file1");
            await Promise.all([p1, p2]);
        });

        it("should return only uploads for no relation when not passed one", async () => {
            const relation = {
                rel_type: RelationType.Thread,
                event_id: "!threadId:server",
            };
            const p1 = contentMessages.sendContentToRoom(file1, roomId, relation, client, undefined);
            const p2 = contentMessages.sendContentToRoom(file2, roomId, undefined, client, undefined);

            const uploads = contentMessages.getCurrentUploads();
            expect(uploads).toHaveLength(1);
            expect(uploads[0].relation).toEqual(undefined);
            expect(uploads[0].fileName).toEqual("file2");
            await Promise.all([p1, p2]);
        });
    });

    describe("cancelUpload", () => {
        it("should cancel in-flight upload", async () => {
            const deferred = Promise.withResolvers<UploadResponse>();
            vi.mocked(client.uploadContent).mockReturnValue(deferred.promise);
            const file1 = new File([], "file1");
            const prom = contentMessages.sendContentToRoom(file1, roomId, undefined, client, undefined);
            // The file is read into memory before it is uploaded.
            await vi.waitFor(() => expect(client.uploadContent).toHaveBeenCalled());
            const { abortController } = vi.mocked(client.uploadContent).mock.calls[0][1]!;
            expect(abortController!.signal.aborted).toBeFalsy();
            const [upload] = contentMessages.getCurrentUploads();
            contentMessages.cancelUpload(upload);
            expect(abortController!.signal.aborted).toBeTruthy();
            deferred.resolve({} as UploadResponse);
            await prom;
        });
    });
});

describe("uploadFile", () => {
    let client: MatrixClient;

    beforeEach(() => {
        vi.clearAllMocks();
        client = createTestClient();
    });

    it("should not encrypt the file if the room isn't encrypted", async () => {
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
        const progressHandler = vi.fn();
        const file = new Blob([]);

        const res = await uploadFile(client, "!roomId:server", file, progressHandler);

        expect(res.url).toBe("mxc://server/file");
        expect(res.file).toBeFalsy();
        expect(encrypt.encryptAttachment).not.toHaveBeenCalled();
        expect(client.uploadContent).toHaveBeenCalledWith(
            expect.any(Blob),
            expect.objectContaining({ progressHandler }),
        );
    });

    it("should encrypt the file if the room is encrypted", async () => {
        vi.spyOn(client.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
        vi.mocked(encrypt.encryptAttachment).mockResolvedValue({
            data: new ArrayBuffer(123),
            info: {} as IEncryptedFile,
        });
        const progressHandler = vi.fn();
        const file = new Blob(["123"]);

        const res = await uploadFile(client, "!roomId:server", file, progressHandler);

        expect(res.url).toBeFalsy();
        expect(res.file).toEqual(
            expect.objectContaining({
                url: "mxc://server/file",
            }),
        );
        expect(encrypt.encryptAttachment).toHaveBeenCalled();
        expect(client.uploadContent).toHaveBeenCalledWith(
            expect.any(Blob),
            expect.objectContaining({
                progressHandler,
                includeFilename: false,
                type: "application/octet-stream",
            }),
        );
        expect(vi.mocked(client.uploadContent).mock.calls[0][0]).not.toBe(file);
    });

    it("should keep the uploaded file so it does not have to be downloaded again", async () => {
        clearUploadedMediaCache();
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/plain" });
        const file = new Blob(["hello"]);

        await uploadFile(client, "!roomId:server", file);

        await expect(queryUploadedMediaCache("mxc://server/plain")!.text()).resolves.toBe("hello");
    });

    it("should upload and keep an in-memory copy of a file rather than the file on disk", async () => {
        clearUploadedMediaCache();
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/plain" });
        const file = new File(["hello"], "image.png", { type: "image/png" });

        await uploadFile(client, "!roomId:server", file);

        const [uploaded, opts] = vi.mocked(client.uploadContent).mock.calls[0];
        expect(uploaded).not.toBe(file);
        expect(uploaded).toBeInstanceOf(Blob);
        expect((uploaded as Blob).type).toBe("image/png");
        await expect((uploaded as Blob).text()).resolves.toBe("hello");
        expect(opts).toEqual(expect.objectContaining({ name: "image.png" }));
        expect(queryUploadedMediaCache("mxc://server/plain")).toBe(uploaded);
    });

    it("should upload a file too big to cache as it is, without keeping it", async () => {
        clearUploadedMediaCache();
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/huge" });
        const file = new File(["hello"], "huge.png", { type: "image/png" });
        Object.defineProperty(file, "size", { value: 65 * 1024 * 1024 });

        await uploadFile(client, "!roomId:server", file);

        expect(client.uploadContent).toHaveBeenCalledWith(file, expect.anything());
        expect(queryUploadedMediaCache("mxc://server/huge")).toBeUndefined();
    });

    it("should keep the plaintext of an encrypted upload rather than the ciphertext", async () => {
        clearUploadedMediaCache();
        vi.spyOn(client.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/encrypted" });
        vi.mocked(encrypt.encryptAttachment).mockResolvedValue({
            data: new ArrayBuffer(123),
            info: {} as IEncryptedFile,
        });
        const file = new Blob(["hello"], { type: "image/png" });

        await uploadFile(client, "!roomId:server", file);

        const cached = queryUploadedMediaCache("mxc://server/encrypted")!;
        expect(cached).not.toBe(file);
        expect(cached.type).toBe("image/png");
        await expect(cached.text()).resolves.toBe("hello");
    });

    it("should throw UploadCanceledError upon aborting the upload", async () => {
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://foo/bar" });
        const file = new Blob([]);
        const controller = new AbortController();
        controller.abort();

        await expect(uploadFile(client, "!roomId:server", file, undefined, controller)).rejects.toThrow(
            UploadCanceledError,
        );
    });
});

describe("sendContentListToRoom analytics", () => {
    const roomId = "!roomId:server";
    let client: MatrixClient;
    let contentMessages: ContentMessages;
    let trackEvent: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        client = createTestClient();
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
        );
        contentMessages = new ContentMessages();
        vi.spyOn(contentMessages, "sendContentToRoom").mockResolvedValue(undefined);
        trackEvent = vi.spyOn(PosthogAnalytics.instance, "trackEvent").mockImplementation(() => {});
        // Automatically continue through the per-file confirmation dialog.
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown, ...rest: any[]) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve([true, false]) } as any;
            }
            // Any other dialog (e.g. the fetching-media-config spinner) never resolves on its own.
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function mkFile(type: string, name = "file"): File {
        return new File(["content"], name, { type });
    }

    it("tracks AttachmentSend with the most common file type when files are sent", async () => {
        const files = [mkFile("image/png", "a.png"), mkFile("image/jpeg", "b.jpg"), mkFile("video/mp4", "c.mp4")];
        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        expect(trackEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                eventName: "AttachmentSend",
                count: 3,
                kind: "local",
                type: "image",
            }),
        );
    });

    it("marks the attachment as a reply and in-thread when applicable", async () => {
        const replyToEvent = { getId: () => "$event" } as any;
        const relation = { rel_type: "m.thread" } as any;
        await contentMessages.sendContentListToRoom([mkFile("text/plain")], roomId, relation, replyToEvent, client);

        expect(trackEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                eventName: "AttachmentSend",
                isReply: true,
                inThread: true,
            }),
        );
    });

    it("tracks AttachmentCancel when the user cancels at the confirmation dialog", async () => {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve([false, false]) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });

        await contentMessages.sendContentListToRoom([mkFile("text/plain")], roomId, undefined, undefined, client);

        expect(trackEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                eventName: "AttachmentCancel",
                kind: "local",
                stage: "Confirmation",
            }),
        );
        expect(contentMessages.sendContentToRoom).not.toHaveBeenCalled();
    });
});

describe("sendContentListToRoom empty files", () => {
    const roomId = "!roomId:server";
    let client: MatrixClient;
    let contentMessages: ContentMessages;

    /** Answers the dialog about empty files with the given choice, and confirms every upload. */
    function answerEmptyFilesDialog(shouldContinue: boolean): void {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadFailureDialog) return { finished: Promise.resolve([shouldContinue]) } as any;
            if (component === UploadConfirmDialog) return { finished: Promise.resolve([true, false]) } as any;
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
    }

    beforeEach(() => {
        client = createTestClient();
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
        );
        contentMessages = new ContentMessages();
        vi.spyOn(contentMessages, "sendContentToRoom").mockResolvedValue(undefined);
        vi.spyOn(PosthogAnalytics.instance, "trackEvent").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const empty = new File([], "empty.gif", { type: "image/gif" });
    const full = new File(["content"], "full.txt", { type: "text/plain" });

    it("does not upload an empty file", async () => {
        answerEmptyFilesDialog(false);
        await contentMessages.sendContentListToRoom([empty], roomId, undefined, undefined, client);

        expect(Modal.createDialog).toHaveBeenCalledWith(
            UploadFailureDialog,
            expect.objectContaining({ reason: "empty", badFiles: [empty], totalFiles: 1 }),
        );
        expect(contentMessages.sendContentToRoom).not.toHaveBeenCalled();
    });

    it("uploads the other files if the user chooses to", async () => {
        answerEmptyFilesDialog(true);
        await contentMessages.sendContentListToRoom([empty, full], roomId, undefined, undefined, client);

        expect(Modal.createDialog).toHaveBeenCalledWith(
            UploadFailureDialog,
            expect.objectContaining({ reason: "empty", badFiles: [empty], totalFiles: 2 }),
        );
        expect(contentMessages.sendContentToRoom).toHaveBeenCalledTimes(1);
        expect(vi.mocked(contentMessages.sendContentToRoom).mock.calls[0][0]).toBe(full);
    });

    it("uploads nothing if the user cancels", async () => {
        answerEmptyFilesDialog(false);
        await contentMessages.sendContentListToRoom([empty, full], roomId, undefined, undefined, client);

        expect(contentMessages.sendContentToRoom).not.toHaveBeenCalled();
    });
});

describe("sendContentListToRoom metadata choice", () => {
    const roomId = "!roomId:server";
    let client: MatrixClient;
    let contentMessages: ContentMessages;

    /** Answers each upload dialog in turn with the given results. */
    function answerDialogs(...results: [boolean, boolean, boolean | undefined][]): void {
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) {
                return { finished: Promise.resolve(results.shift()) } as any;
            }
            return { finished: new Promise(() => {}), close: vi.fn() } as any;
        });
    }

    function stripMetadataArguments(): unknown[] {
        return vi.mocked(contentMessages.sendContentToRoom).mock.calls.map((call) => call[6]);
    }

    beforeEach(() => {
        client = createTestClient();
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
        );
        contentMessages = new ContentMessages();
        vi.spyOn(contentMessages, "sendContentToRoom").mockResolvedValue(undefined);
        vi.spyOn(PosthogAnalytics.instance, "trackEvent").mockImplementation(() => {});
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, null);
    });

    const files = (): File[] => [
        new File(["a"], "a.jpg", { type: "image/jpeg" }),
        new File(["b"], "b.jpg", { type: "image/jpeg" }),
    ];

    it("passes the choice made for each file", async () => {
        answerDialogs([true, false, false], [true, false, true]);
        await contentMessages.sendContentListToRoom(files(), roomId, undefined, undefined, client);
        expect(stripMetadataArguments()).toEqual([false, true]);
    });

    it("applies the last choice to files sent with Upload all", async () => {
        answerDialogs([true, true, false]);
        await contentMessages.sendContentListToRoom(files(), roomId, undefined, undefined, client);
        expect(stripMetadataArguments()).toEqual([false, false]);
    });

    it("does not remove metadata when the dialog offers no choice and the labs feature is disabled", async () => {
        answerDialogs([true, false, undefined], [true, false, undefined]);
        await contentMessages.sendContentListToRoom(files(), roomId, undefined, undefined, client);
        expect(stripMetadataArguments()).toEqual([false, false]);
    });

    it("removes metadata when the dialog offers no choice and the labs feature is enabled", async () => {
        await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, true);
        answerDialogs([true, false, undefined], [true, false, undefined]);
        await contentMessages.sendContentListToRoom(files(), roomId, undefined, undefined, client);
        expect(stripMetadataArguments()).toEqual([true, true]);
    });
});
