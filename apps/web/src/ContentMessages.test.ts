/*
Copyright 2026 Element Creations Ltd.
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import "vitest-canvas-mock";
import { type ComponentProps, type ReactElement } from "react";
import {
    type IContent,
    type ISendEventResponse,
    type MatrixClient,
    MatrixError,
    RelationType,
    type UploadResponse,
} from "matrix-js-sdk/src/matrix";
import { type ImageInfo } from "matrix-js-sdk/src/types";
import encrypt, { type IEncryptedFile } from "matrix-encrypt-attachment";
import { createTestClient, mkEvent } from "test-utils";

import ContentMessages, { UploadCanceledError, uploadFile } from "./ContentMessages";
import { clearUploadedMediaCache, queryUploadedMediaCache } from "./utils/UploadedMediaCache";
import { doMaybeLocalRoomAction } from "./utils/local-room";
import { BlurhashEncoder } from "./BlurhashEncoder";
import Modal from "./Modal";
import ErrorDialog from "./components/views/dialogs/ErrorDialog";
import UploadConfirmDialog from "./components/views/dialogs/UploadConfirmDialog";
import { UploadGalleryDialog } from "./components/views/dialogs/UploadGalleryDialog";
import QuestionDialog, { type IQuestionDialogProps } from "./components/views/dialogs/QuestionDialog";
import { _t } from "./languageHandler";
import { PosthogAnalytics } from "./PosthogAnalytics";
import SettingsStore from "./settings/SettingsStore";
import { SettingLevel } from "./settings/SettingLevel";
import { stripFileMetadata } from "./utils/media/stripFileMetadata";
import { MetadataStripError } from "./utils/media/MetadataStripError";
import { type GalleryItemContent } from "./utils/media/galleryContent";
import { type GalleryRetryChoice } from "./utils/media/askToRetryGalleryUpload";
import dis from "./dispatcher/dispatcher";
import { Action } from "./dispatcher/actions";
import { type GalleryUploadChoice, type GalleryUploadViewModel } from "./viewmodels/room/GalleryUploadViewModel";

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

        it("should keep the other uploads when one finishes before them", async () => {
            const first = Promise.withResolvers<UploadResponse>();
            vi.mocked(client.uploadContent)
                .mockReturnValueOnce(first.promise)
                .mockResolvedValueOnce({ content_uri: "mxc://server/file2" });
            const p1 = contentMessages.sendContentToRoom(file1, roomId, undefined, client, undefined);
            await contentMessages.sendContentToRoom(file2, roomId, undefined, client, undefined);

            expect(contentMessages.getCurrentUploads().map((upload) => upload.fileName)).toEqual(["file1"]);
            first.resolve({ content_uri: "mxc://server/file1" });
            await p1;
            expect(contentMessages.getCurrentUploads()).toEqual([]);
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

describe("sendGalleryToRoom", () => {
    const roomId = "!roomId:server";
    let client: MatrixClient;
    let contentMessages: ContentMessages;
    let dialogSpy: ReturnType<typeof vi.spyOn>;

    /** Answers the question what to do after items failed to upload, in turn. */
    let retryAnswers: GalleryRetryChoice[];

    function mkImage(name: string, content = "image"): File {
        return new File([content], name, { type: "image/png" });
    }

    /** Uploads each file to an mxc URI named after the file. */
    function uploadByName(): void {
        vi.mocked(client.uploadContent).mockImplementation(async (file, opts) => ({
            content_uri: `mxc://server/${opts?.name ?? "encrypted"}`,
        }));
    }

    function sentContents(): IContent[] {
        return vi.mocked(client.sendMessage).mock.calls.map((call) => call[2] as IContent);
    }

    function itemNames(content: IContent): string[] {
        return content.itemtypes.map((item: GalleryItemContent) => item.body);
    }

    /** The labels of the buttons offered by a dialog asking what to do after items failed to upload, but cancel. */
    function offeredButtons(props: Record<string, unknown>): unknown[] {
        const extraButtons = (props.extraButtons ?? []) as ReactElement<{ children: unknown }>[];
        return [props.button, ...extraButtons.map((button) => button.props.children)];
    }

    /** The props of the dialogs of the given component that were opened. */
    function dialogProps(component: unknown): Record<string, unknown>[] {
        return vi
            .mocked(Modal.createDialog)
            .mock.calls.filter((call) => call[0] === component)
            .map((call) => call[1] as Record<string, unknown>);
    }

    beforeEach(() => {
        client = createTestClient();
        contentMessages = new ContentMessages();
        retryAnswers = [];
        Object.defineProperty(global.Image.prototype, "src", {
            configurable: true,
            set() {
                window.setTimeout(() => this.onload());
            },
        });
        Object.defineProperty(global.Image.prototype, "height", { configurable: true, get: () => 600 });
        Object.defineProperty(global.Image.prototype, "width", { configurable: true, get: () => 800 });
        vi.mocked(BlurhashEncoder.instance.getBlurhash).mockResolvedValue("blurhashstring");
        uploadByName();
        dialogSpy = vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown, props?: unknown) => {
            if (component === QuestionDialog) {
                const answer = retryAnswers.shift();
                const { promise, resolve } = Promise.withResolvers<[boolean?]>();
                const extraButtons = ((props as IQuestionDialogProps).extraButtons ?? []) as ReactElement<{
                    onClick(): void;
                }>[];
                const button = extraButtons.find((extraButton) => extraButton.key === answer);
                if (button) {
                    // Click the other button, once the dialog is open
                    setTimeout(() => button.props.onClick());
                } else {
                    // The primary button, or cancel
                    resolve([answer !== undefined]);
                }
                return { finished: promise, close: (...args: [boolean?]) => resolve(args) } as unknown as ReturnType<
                    typeof Modal.createDialog
                >;
            }
            return { finished: Promise.resolve([]), close: vi.fn() } as unknown as ReturnType<
                typeof Modal.createDialog
            >;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("sends images as one gallery, shaped like the galleries of Element X", async () => {
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        expect(client.sendMessage).toHaveBeenCalledTimes(1);
        expect(client.sendMessage).toHaveBeenCalledWith(roomId, null, {
            "msgtype": "dm.filament.gallery",
            "body": "",
            "itemtypes": [
                {
                    itemtype: "m.image",
                    body: "a.png",
                    info: expect.objectContaining({ mimetype: "image/png", size: 5, w: 800, h: 600 }),
                    url: "mxc://server/a.png",
                },
                {
                    itemtype: "m.image",
                    body: "b.png",
                    info: expect.objectContaining({ mimetype: "image/png", size: 5, w: 800, h: 600 }),
                    url: "mxc://server/b.png",
                },
            ],
            "m.mentions": {},
        });
    });

    it("keeps the uploaded media so the local echo does not download it again", async () => {
        clearUploadedMediaCache();
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        const [content] = sentContents();
        for (const item of content.itemtypes as GalleryItemContent[]) {
            expect(queryUploadedMediaCache(item.url!)).toBeDefined();
        }
    });

    it("sends the caption as the body of the gallery, with HTML for markdown", async () => {
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
            undefined,
            false,
            "A **good** day",
        );

        expect(sentContents()[0]).toEqual(
            expect.objectContaining({
                body: "A **good** day",
                format: "org.matrix.custom.html",
                formatted_body: "A <strong>good</strong> day",
            }),
        );
    });

    it("sends in a thread, as a reply", async () => {
        const replyToEvent = mkEvent({
            type: "m.room.message",
            user: "@bob:test",
            room: roomId,
            content: {},
            event: true,
        });
        const relation = { rel_type: RelationType.Thread, event_id: "$thread" };
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            relation,
            client,
            replyToEvent,
        );

        expect(client.sendMessage).toHaveBeenCalledWith(
            roomId,
            "$thread",
            expect.objectContaining({
                "msgtype": "dm.filament.gallery",
                "m.mentions": { user_ids: ["@bob:test"] },
                "m.relates_to": expect.objectContaining({
                    "rel_type": RelationType.Thread,
                    "event_id": "$thread",
                    "m.in_reply_to": { event_id: replyToEvent.getId() },
                }),
            }),
        );
    });

    it("sends encrypted items in an encrypted room", async () => {
        vi.spyOn(client.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        vi.mocked(encrypt.encryptAttachment).mockResolvedValue({
            data: new ArrayBuffer(8),
            info: { v: "v2" } as IEncryptedFile,
        });
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        const [content] = sentContents();
        expect(content.itemtypes).toHaveLength(2);
        for (const item of content.itemtypes as GalleryItemContent[]) {
            expect(item.url).toBeUndefined();
            expect(item.file).toEqual({ v: "v2", url: "mxc://server/encrypted" });
        }
    });

    it("sends a single image as a message of its own, with the caption", async () => {
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png")],
            roomId,
            undefined,
            client,
            undefined,
            undefined,
            false,
            "Caption",
        );

        expect(sentContents()).toEqual([
            expect.objectContaining({
                msgtype: "m.image",
                body: "Caption",
                filename: "a.png",
                url: "mxc://server/a.png",
            }),
        ]);
    });

    it("names the upload of a single image after its file", async () => {
        const deferred = Promise.withResolvers<UploadResponse>();
        vi.mocked(client.uploadContent).mockReturnValue(deferred.promise);
        const prom = contentMessages.sendGalleryToRoom([mkImage("a.png")], roomId, undefined, client, undefined);

        expect(contentMessages.getCurrentUploads().map((upload) => upload.fileName)).toEqual(["a.png"]);
        deferred.resolve({ content_uri: "mxc://server/a.png" });
        await prom;
    });

    it("splits more items than a gallery holds into several galleries, with the caption on the first", async () => {
        const files = Array.from({ length: 61 }, (_, i) => mkImage(`${i}.png`));
        await contentMessages.sendGalleryToRoom(files, roomId, undefined, client, undefined, undefined, false, "Hi");

        const contents = sentContents();
        expect(contents.map((content) => content.itemtypes.length)).toEqual([31, 30]);
        expect(contents.map((content) => content.body)).toEqual(["Hi", ""]);
        expect(contents.flatMap(itemNames)).toEqual(files.map((file) => file.name));
    });

    it("splits items too big for one event", async () => {
        // Names long enough that two items don't fit in one encrypted event
        const files = [mkImage(`a${"a".repeat(25_000)}.png`), mkImage(`b${"b".repeat(25_000)}.png`)];
        vi.spyOn(client.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        vi.mocked(encrypt.encryptAttachment).mockResolvedValue({
            data: new ArrayBuffer(8),
            info: {} as IEncryptedFile,
        });
        await contentMessages.sendGalleryToRoom(files, roomId, undefined, client, undefined);

        expect(sentContents().map((content) => content.msgtype)).toEqual(["m.image", "m.image"]);
    });

    it("sends items that can't be read as images as messages of their own, after the gallery", async () => {
        // The second image can't be thumbnailed, so it is sent as a file
        vi.mocked(BlurhashEncoder.instance.getBlurhash)
            .mockResolvedValueOnce("blurhashstring")
            .mockRejectedValueOnce("NOT_AN_IMAGE")
            .mockResolvedValue("blurhashstring");
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.heic"), mkImage("c.png")],
            roomId,
            undefined,
            client,
            undefined,
            undefined,
            false,
            "Hi",
        );

        const contents = sentContents();
        expect(contents).toHaveLength(2);
        expect(contents[0]).toEqual(expect.objectContaining({ msgtype: "dm.filament.gallery", body: "Hi" }));
        expect(itemNames(contents[0])).toEqual(["a.png", "c.png"]);
        expect(contents[1]).toEqual(expect.objectContaining({ msgtype: "m.file", body: "b.heic" }));
    });

    it("waits for the messages before it", async () => {
        const before = Promise.withResolvers<void>();
        const prom = contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
            before.promise,
        );
        await vi.waitFor(() => expect(client.uploadContent).toHaveBeenCalledTimes(2));
        expect(client.sendMessage).not.toHaveBeenCalled();
        before.resolve();
        await prom;
        expect(client.sendMessage).toHaveBeenCalled();
    });

    it("shows the progress of all items as one upload", async () => {
        const uploads = [Promise.withResolvers<UploadResponse>(), Promise.withResolvers<UploadResponse>()];
        vi.mocked(client.uploadContent).mockImplementation(
            () => uploads[vi.mocked(client.uploadContent).mock.calls.length - 1].promise,
        );
        const prom = contentMessages.sendGalleryToRoom(
            [mkImage("a.png", "aaaaa"), mkImage("b.png", "bbbbbbbbbb")],
            roomId,
            undefined,
            client,
            undefined,
        );

        const [upload] = contentMessages.getCurrentUploads();
        expect(upload.fileName).toBe("a gallery of 2 items");
        expect(upload.total).toBe(15);
        await vi.waitFor(() => expect(client.uploadContent).toHaveBeenCalledTimes(2));
        const [first, second] = vi.mocked(client.uploadContent).mock.calls.map((call) => call[1]!.progressHandler!);
        first({ loaded: 2, total: 5 });
        second({ loaded: 4, total: 10 });
        expect(upload.loaded).toBe(6);
        expect(upload.total).toBe(15);

        uploads[0].resolve({ content_uri: "mxc://server/a" });
        uploads[1].resolve({ content_uri: "mxc://server/b" });
        await prom;
        expect(contentMessages.getCurrentUploads()).toEqual([]);
    });

    it("sends nothing once cancelled", async () => {
        const deferred = Promise.withResolvers<UploadResponse>();
        vi.mocked(client.uploadContent).mockReturnValue(deferred.promise);
        const prom = contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );
        await vi.waitFor(() => expect(client.uploadContent).toHaveBeenCalledTimes(2));

        const [upload] = contentMessages.getCurrentUploads();
        contentMessages.cancelUpload(upload);
        for (const call of vi.mocked(client.uploadContent).mock.calls) {
            expect(call[1]!.abortController!.signal.aborted).toBe(true);
        }
        deferred.reject(new Error("aborted"));
        await prom;

        expect(client.sendMessage).not.toHaveBeenCalled();
        expect(dialogSpy).not.toHaveBeenCalled();
        expect(contentMessages.getCurrentUploads()).toEqual([]);
    });

    it("sends no more galleries once cancelled", async () => {
        const dispatchSpy = vi.spyOn(dis, "dispatch");
        const firstSend = Promise.withResolvers<ISendEventResponse>();
        vi.mocked(client.sendMessage).mockReturnValueOnce(firstSend.promise);
        const files = Array.from({ length: 61 }, (_, i) => mkImage(`${i}.png`));
        const prom = contentMessages.sendGalleryToRoom(files, roomId, undefined, client, undefined);
        await vi.waitFor(() => expect(client.sendMessage).toHaveBeenCalledTimes(1));

        const [upload] = contentMessages.getCurrentUploads();
        contentMessages.cancelUpload(upload);
        firstSend.resolve({ event_id: "$first" });
        await prom;

        expect(client.sendMessage).toHaveBeenCalledTimes(1);
        expect(dispatchSpy).not.toHaveBeenCalledWith(expect.objectContaining({ action: Action.UploadFinished }));
        expect(dispatchSpy).not.toHaveBeenCalledWith({ action: "message_sent" });
        expect(dialogSpy).not.toHaveBeenCalled();
        expect(contentMessages.getCurrentUploads()).toEqual([]);
    });

    it("uploads only the items that failed when trying again", async () => {
        retryAnswers = ["retry"];
        let failed = false;
        vi.mocked(client.uploadContent).mockImplementation(async (file, opts) => {
            if (opts?.name === "b.png" && !failed) {
                failed = true;
                throw new Error("network");
            }
            return { content_uri: `mxc://server/${opts?.name}` };
        });
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png"), mkImage("c.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        expect(dialogProps(QuestionDialog)).toEqual([
            expect.objectContaining({ description: _t("upload_file|gallery_upload_failed", { count: 1 }) }),
        ]);
        expect(offeredButtons(dialogProps(QuestionDialog)[0])).toEqual([
            _t("action|retry"),
            _t("upload_file|gallery_send_without_failed", { count: 1 }),
        ]);
        expect(vi.mocked(client.uploadContent).mock.calls.map((call) => call[1]!.name)).toEqual([
            "a.png",
            "b.png",
            "c.png",
            "b.png",
        ]);
        expect((sentContents()[0].itemtypes as GalleryItemContent[]).map((item) => item.url)).toEqual([
            "mxc://server/a.png",
            "mxc://server/b.png",
            "mxc://server/c.png",
        ]);
    });

    it("shows the progress of the items uploaded before when trying again", async () => {
        retryAnswers = ["retry"];
        const retried = Promise.withResolvers<UploadResponse>();
        let failed = false;
        vi.mocked(client.uploadContent).mockImplementation(async (file, opts) => {
            if (opts?.name === "b.png") {
                if (failed) return retried.promise;
                failed = true;
                throw new Error("network");
            }
            return { content_uri: `mxc://server/${opts?.name}` };
        });
        const prom = contentMessages.sendGalleryToRoom(
            [mkImage("a.png", "aaaaa"), mkImage("b.png", "bb"), mkImage("c.png", "ccc")],
            roomId,
            undefined,
            client,
            undefined,
        );
        await vi.waitFor(() => expect(client.uploadContent).toHaveBeenCalledTimes(4));

        const [upload] = contentMessages.getCurrentUploads();
        expect(upload.loaded).toBe(8);
        expect(upload.total).toBe(10);
        retried.resolve({ content_uri: "mxc://server/b.png" });
        await prom;
    });

    it("sends the gallery without the items that failed, if asked", async () => {
        retryAnswers = ["skip"];
        vi.mocked(client.uploadContent).mockImplementation(async (file, opts) => {
            if (opts?.name === "b.png") {
                throw new MatrixError({ errcode: "M_TOO_LARGE", error: "File size limit exceeded" }, 413);
            }
            return { content_uri: `mxc://server/${opts?.name}` };
        });
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png"), mkImage("c.png")],
            roomId,
            undefined,
            client,
            undefined,
            undefined,
            false,
            "Hi",
        );

        expect(dialogProps(QuestionDialog)).toEqual([
            expect.objectContaining({ description: _t("upload_file|gallery_upload_failed_size", { count: 1 }) }),
        ]);
        // An item too big fails again every time, so trying again isn't offered
        expect(offeredButtons(dialogProps(QuestionDialog)[0])).toEqual([
            _t("upload_file|gallery_send_without_failed", { count: 1 }),
        ]);
        expect(sentContents()).toHaveLength(1);
        expect(sentContents()[0].body).toBe("Hi");
        expect(itemNames(sentContents()[0])).toEqual(["a.png", "c.png"]);
        expect(vi.mocked(client.uploadContent)).toHaveBeenCalledTimes(3);
    });

    it("offers to send items whose metadata can't be removed with their metadata", async () => {
        retryAnswers = ["keepMetadata"];
        vi.mocked(stripFileMetadata).mockImplementation(async (file: File) => {
            if (file.name === "b.png") throw new MetadataStripError("Not a PNG");
            return file;
        });
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png"), mkImage("c.png")],
            roomId,
            undefined,
            client,
            undefined,
            undefined,
            true,
        );
        const stripped = vi.mocked(stripFileMetadata).mock.calls.map(([file]) => file.name);
        vi.mocked(stripFileMetadata).mockImplementation(async (file: File) => file);

        expect(dialogProps(QuestionDialog)).toEqual([
            expect.objectContaining({ description: _t("upload_file|gallery_upload_failed_metadata", { count: 1 }) }),
        ]);
        // Removing the metadata fails again every time, so trying again as before isn't offered
        expect(offeredButtons(dialogProps(QuestionDialog)[0])).toEqual([
            _t("upload_file|gallery_send_with_metadata"),
            _t("upload_file|gallery_send_without_failed", { count: 1 }),
        ]);
        // The item is uploaded again without removing its metadata
        expect(stripped).toEqual(["a.png", "b.png", "c.png"]);
        expect(vi.mocked(client.uploadContent).mock.calls.map((call) => call[1]!.name)).toEqual([
            "a.png",
            "c.png",
            "b.png",
        ]);
        expect(itemNames(sentContents()[0])).toEqual(["a.png", "b.png", "c.png"]);
    });

    it("offers to try again and to keep metadata when items failed both ways", async () => {
        retryAnswers = ["keepMetadata"];
        let failed = false;
        vi.mocked(client.uploadContent).mockImplementation(async (file, opts) => {
            if (opts?.name === "a.png" && !failed) {
                failed = true;
                throw new Error("network");
            }
            return { content_uri: `mxc://server/${opts?.name}` };
        });
        vi.mocked(stripFileMetadata).mockImplementation(async (file: File) => {
            if (file.name === "b.png") throw new MetadataStripError("Not a PNG");
            return file;
        });
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png"), mkImage("c.png")],
            roomId,
            undefined,
            client,
            undefined,
            undefined,
            true,
        );
        const stripped = vi.mocked(stripFileMetadata).mock.calls.map(([file]) => file.name);
        vi.mocked(stripFileMetadata).mockImplementation(async (file: File) => file);

        expect(dialogProps(QuestionDialog)).toEqual([
            expect.objectContaining({
                description: _t("upload_file|gallery_upload_failed_some_metadata", { count: 2 }),
            }),
        ]);
        expect(offeredButtons(dialogProps(QuestionDialog)[0])).toEqual([
            _t("action|retry"),
            _t("upload_file|gallery_send_with_metadata"),
            _t("upload_file|gallery_send_without_failed", { count: 2 }),
        ]);
        // Only the item whose metadata couldn't be removed keeps it
        expect(stripped).toEqual(["a.png", "b.png", "c.png", "a.png"]);
        expect(itemNames(sentContents()[0])).toEqual(["a.png", "b.png", "c.png"]);
    });

    it("only offers to try again when every item failed", async () => {
        vi.mocked(client.uploadContent).mockImplementation(async (file, opts) => {
            if (opts?.name === "a.png") throw new Error("network");
            throw new MatrixError({ errcode: "M_TOO_LARGE", error: "File size limit exceeded" }, 413);
        });
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        expect(dialogProps(QuestionDialog)).toEqual([
            expect.objectContaining({ description: _t("upload_file|gallery_upload_failed", { count: 2 }) }),
        ]);
        // Nothing was uploaded, so the gallery can't be sent without the items that failed
        expect(offeredButtons(dialogProps(QuestionDialog)[0])).toEqual([_t("action|retry")]);
        expect(client.sendMessage).not.toHaveBeenCalled();
    });

    it("only explains why when every item is too big", async () => {
        vi.mocked(client.uploadContent).mockRejectedValue(
            new MatrixError({ errcode: "M_TOO_LARGE", error: "File size limit exceeded" }, 413),
        );
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        // There is nothing to try again and nothing left to send
        expect(dialogProps(QuestionDialog)).toEqual([]);
        expect(dialogProps(ErrorDialog)).toEqual([
            expect.objectContaining({ description: _t("upload_file|gallery_upload_failed_size_all", { count: 2 }) }),
        ]);
        expect(client.sendMessage).not.toHaveBeenCalled();
        expect(contentMessages.getCurrentUploads()).toEqual([]);
    });

    it("sends nothing if the user does not try again", async () => {
        vi.mocked(client.uploadContent).mockImplementation(async (file, opts) => {
            if (opts?.name === "b.png") throw new Error("network");
            return { content_uri: `mxc://server/${opts?.name}` };
        });
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        expect(dialogProps(QuestionDialog)).toHaveLength(1);
        expect(client.sendMessage).not.toHaveBeenCalled();
        expect(contentMessages.getCurrentUploads()).toEqual([]);
    });

    it("describes a single image that failed as a file", async () => {
        vi.mocked(client.uploadContent).mockRejectedValue(new Error("network"));
        await contentMessages.sendGalleryToRoom([mkImage("a.png")], roomId, undefined, client, undefined);

        expect(dialogProps(QuestionDialog)).toEqual([
            expect.objectContaining({ description: _t("upload_failed_generic", { fileName: "a.png" }) }),
        ]);
    });

    it("forgets the size limit when an item is too big", async () => {
        // As fetched before the upload
        (contentMessages as unknown as { mediaConfig: object }).mediaConfig = { "m.upload.size": 1000 };
        expect(contentMessages.getUploadLimit()).toBe(1000);
        vi.mocked(client.uploadContent).mockImplementation(async (file, opts) => {
            if (opts?.name === "b.png") {
                throw new MatrixError({ errcode: "M_TOO_LARGE", error: "File size limit exceeded" }, 413);
            }
            return { content_uri: `mxc://server/${opts?.name}` };
        });
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        expect(contentMessages.getUploadLimit()).toBeNull();
    });

    it("shows an error if the gallery can't be sent", async () => {
        vi.mocked(client.sendMessage).mockRejectedValue(new Error("offline"));
        await contentMessages.sendGalleryToRoom(
            [mkImage("a.png"), mkImage("b.png")],
            roomId,
            undefined,
            client,
            undefined,
        );

        expect(dialogProps(ErrorDialog)).toEqual([
            expect.objectContaining({ description: _t("upload_file|gallery_send_failed") }),
        ]);
        expect(contentMessages.getCurrentUploads()).toEqual([]);
    });

    it("still sends the other galleries when one can't be sent", async () => {
        const dispatchSpy = vi.spyOn(dis, "dispatch");
        vi.mocked(client.sendMessage)
            .mockRejectedValueOnce(new MatrixError({ errcode: "M_TOO_LARGE" }, 413))
            .mockResolvedValue({ event_id: "$event" });
        const files = Array.from({ length: 61 }, (_, i) => mkImage(`${i}.png`));
        await contentMessages.sendGalleryToRoom(files, roomId, undefined, client, undefined, undefined, false, "Hi");

        expect(sentContents().map((content) => content.itemtypes.length)).toEqual([31, 30]);
        expect(dialogProps(ErrorDialog)).toEqual([
            expect.objectContaining({ description: _t("upload_file|gallery_send_failed") }),
        ]);
        expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ action: Action.UploadFailed }));
        expect(dispatchSpy).not.toHaveBeenCalledWith(expect.objectContaining({ action: Action.UploadFinished }));
    });
});

describe("sendContentListToRoom galleries", () => {
    const roomId = "!roomId:server";
    let client: MatrixClient;
    let contentMessages: ContentMessages;
    let confirmAnswers: Parameters<ComponentProps<typeof UploadConfirmDialog>["onFinished"]>[];
    let galleryAnswers: (GalleryUploadChoice | "back" | undefined)[];

    const image = (name: string): File => new File(["i"], name, { type: "image/png" });
    const video = (name: string): File => new File(["v"], name, { type: "video/mp4" });
    const pdf = (name: string): File => new File(["p"], name, { type: "application/pdf" });

    function confirmDialogProps(): ComponentProps<typeof UploadConfirmDialog>[] {
        return vi
            .mocked(Modal.createDialog)
            .mock.calls.filter((call) => call[0] === UploadConfirmDialog)
            .map((call) => call[1] as ComponentProps<typeof UploadConfirmDialog>);
    }

    /** The view models of the gallery dialogs that were opened. */
    function galleryVms(): GalleryUploadViewModel[] {
        return vi
            .mocked(Modal.createDialog)
            .mock.calls.filter((call) => call[0] === UploadGalleryDialog)
            .map((call) => (call[1] as ComponentProps<typeof UploadGalleryDialog>).vm);
    }

    function fakeModal(finished: Promise<unknown>): ReturnType<typeof Modal.createDialog> {
        return { finished, close: vi.fn() } as unknown as ReturnType<typeof Modal.createDialog>;
    }

    beforeEach(async () => {
        client = createTestClient();
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(doMaybeLocalRoomAction).mockImplementation(
            <T>(roomId: string, fn: (actualRoomId: string) => Promise<T>) => fn(roomId),
        );
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
        contentMessages = new ContentMessages();
        vi.spyOn(contentMessages, "sendContentToRoom").mockResolvedValue(undefined);
        vi.spyOn(contentMessages, "sendGalleryToRoom").mockResolvedValue(undefined);
        vi.spyOn(PosthogAnalytics.instance, "trackEvent").mockImplementation(() => {});
        confirmAnswers = [];
        galleryAnswers = [];
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) {
                return fakeModal(Promise.resolve(confirmAnswers.shift() ?? [true, true]));
            }
            if (component === UploadGalleryDialog) {
                return fakeModal(Promise.resolve([galleryAnswers.shift()]));
            }
            return fakeModal(new Promise(() => {}));
        });
        await SettingsStore.setValue("feature_send_galleries", null, SettingLevel.DEVICE, true);
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await SettingsStore.setValue("feature_send_galleries", null, SettingLevel.DEVICE, null);
        await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, null);
    });

    it("does not offer a gallery when the labs feature is disabled", async () => {
        await SettingsStore.setValue("feature_send_galleries", null, SettingLevel.DEVICE, null);
        await contentMessages.sendContentListToRoom([image("a"), image("b")], roomId, undefined, undefined, client);

        expect(confirmDialogProps()[0].galleryFileCount).toBe(0);
    });

    it("offers a gallery of the images and videos from the file shown on", async () => {
        confirmAnswers = [
            [true, false],
            [true, false],
            [true, false],
            [true, false],
        ];
        await contentMessages.sendContentListToRoom(
            [image("a"), pdf("b"), video("c"), image("d")],
            roomId,
            undefined,
            undefined,
            client,
        );

        expect(confirmDialogProps().map((props) => props.galleryFileCount)).toEqual([3, 0, 2, 1]);
    });

    it("sends the chosen images and videos as a gallery, and the other files as before", async () => {
        const files = [image("a"), pdf("b"), video("c"), image("d")];
        confirmAnswers = [
            [true, false, undefined, true],
            [true, false],
        ];
        galleryAnswers = [{ files: [files[0], files[3]], caption: "Hi", stripMetadata: true }];
        const relation = { rel_type: RelationType.Thread, event_id: "$thread" };
        await contentMessages.sendContentListToRoom(files, roomId, relation, undefined, client);

        const [vm] = galleryVms();
        expect(vm.getSnapshot().items.map((item) => item.name)).toEqual(["a", "c", "d"]);
        expect(vm.getSnapshot().otherFileCount).toBe(1);
        expect(contentMessages.sendGalleryToRoom).toHaveBeenCalledWith(
            [files[0], files[3]],
            roomId,
            relation,
            client,
            undefined,
            expect.any(Promise),
            true,
            "Hi",
        );
        // The video removed from the gallery is not sent, and the PDF is confirmed on its own
        expect(confirmDialogProps().map((props) => props.file)).toEqual([files[0], files[1]]);
        expect(confirmDialogProps()[1]).toEqual(
            expect.objectContaining({ currentIndex: 0, totalFiles: 1, galleryFileCount: 0 }),
        );
        expect(contentMessages.sendContentToRoom).toHaveBeenCalledTimes(1);
        expect(vi.mocked(contentMessages.sendContentToRoom).mock.calls[0][0]).toBe(files[1]);
    });

    it("keeps the preview of the gallery until its dialog closes", async () => {
        const gallery = Promise.withResolvers<[GalleryUploadChoice | "back" | undefined]>();
        vi.mocked(Modal.createDialog).mockImplementation((component: unknown) => {
            if (component === UploadConfirmDialog) return fakeModal(Promise.resolve([true, false, undefined, true]));
            if (component === UploadGalleryDialog) return fakeModal(gallery.promise);
            return fakeModal(new Promise(() => {}));
        });
        const prom = contentMessages.sendContentListToRoom(
            [image("a"), image("b")],
            roomId,
            undefined,
            undefined,
            client,
        );
        await vi.waitFor(() => expect(galleryVms()).toHaveLength(1));

        const [vm] = galleryVms();
        expect(vm.isDisposed).toBe(false);
        gallery.resolve([undefined]);
        await prom;
        expect(vm.isDisposed).toBe(true);
    });

    it("offers to remove metadata as chosen before, and counts galleries for an encrypted room", async () => {
        await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, true);
        vi.spyOn(client.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        confirmAnswers = [[true, false, false, true]];
        galleryAnswers = [undefined];
        const files = Array.from({ length: 55 }, (_, i) => image(`PXL_20261227_${153012345 + i}.jpg`));
        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        const [vm] = galleryVms();
        expect(vm.getSnapshot()).toEqual(expect.objectContaining({ stripMetadata: false, galleryCount: 2 }));
    });

    it("counts only the files sent in analytics", async () => {
        const files = [image("a"), image("b"), image("c")];
        confirmAnswers = [[true, false, undefined, true]];
        galleryAnswers = [{ files: [files[0], files[2]], caption: "" }];
        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        expect(PosthogAnalytics.instance.trackEvent).toHaveBeenCalledWith(
            expect.objectContaining({ eventName: "AttachmentSend", count: 2, type: "image" }),
        );
    });

    it("confirms the same file again after going back from the gallery", async () => {
        const files = [image("a"), image("b")];
        confirmAnswers = [
            [true, false, undefined, true],
            [true, true],
        ];
        galleryAnswers = ["back"];
        await contentMessages.sendContentListToRoom(files, roomId, undefined, undefined, client);

        expect(confirmDialogProps().map((props) => props.file)).toEqual([files[0], files[0]]);
        expect(contentMessages.sendGalleryToRoom).not.toHaveBeenCalled();
        expect(contentMessages.sendContentToRoom).toHaveBeenCalledTimes(2);
    });

    it("sends nothing when the gallery dialog is closed", async () => {
        confirmAnswers = [[true, false, undefined, true]];
        galleryAnswers = [undefined];
        await contentMessages.sendContentListToRoom([image("a"), image("b")], roomId, undefined, undefined, client);

        expect(contentMessages.sendGalleryToRoom).not.toHaveBeenCalled();
        expect(contentMessages.sendContentToRoom).not.toHaveBeenCalled();
    });
});
