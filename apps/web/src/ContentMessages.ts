/*
Copyright 2024 New Vector Ltd.
Copyright 2020 The Matrix.org Foundation C.I.C.
Copyright 2019 New Vector Ltd
Copyright 2015, 2016 OpenMarket Ltd

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    type IContent,
    type MatrixClient,
    MsgType,
    HTTPError,
    type IEventRelation,
    type ISendEventResponse,
    type MatrixEvent,
    type UploadOpts,
    type UploadProgress,
    THREAD_RELATION_TYPE,
} from "matrix-js-sdk/src/matrix";
import {
    type ImageInfo,
    type AudioInfo,
    type VideoInfo,
    type EncryptedFile,
    type MediaEventContent,
    type MediaEventInfo,
    type RoomMessageEventContent,
} from "matrix-js-sdk/src/types";
import encrypt from "matrix-encrypt-attachment";
import { logger } from "matrix-js-sdk/src/logger";
import { removeElement } from "matrix-js-sdk/src/utils";
import type { AttachmentSend } from "@matrix-org/analytics-events/types/typescript/AttachmentSend";
import type { AttachmentCancel } from "@matrix-org/analytics-events/types/typescript/AttachmentCancel";

import dis from "./dispatcher/dispatcher";
import { _t } from "./languageHandler";
import Modal from "./Modal";
import Spinner from "./components/views/elements/Spinner";
import { Action } from "./dispatcher/actions";
import {
    type UploadCanceledPayload,
    type UploadErrorPayload,
    type UploadFinishedPayload,
    type UploadProgressPayload,
    type UploadStartedPayload,
} from "./dispatcher/payloads/UploadPayload";
import { RoomUpload } from "./models/RoomUpload";
import SettingsStore from "./settings/SettingsStore";
import { decorateStartSendingTime, sendRoundTripMetric } from "./sendTimePerformanceMetrics";
import { TimelineRenderingType } from "./contexts/RoomContext";
import { addReplyToMessageContent } from "./utils/Reply";
import ErrorDialog from "./components/views/dialogs/ErrorDialog";
import UploadFailureDialog from "./components/views/dialogs/UploadFailureDialog";
import UploadConfirmDialog from "./components/views/dialogs/UploadConfirmDialog";
import { UploadGalleryDialog } from "./components/views/dialogs/UploadGalleryDialog";
import { createThumbnail } from "./utils/image-media";
import { attachMentions, attachRelation } from "./utils/messages.ts";
import { doMaybeLocalRoomAction } from "./utils/local-room";
import { blobIsAnimated, blobIsHiDpiPng } from "./utils/Image.ts";
import { PosthogAnalytics } from "./PosthogAnalytics.ts";
import { cacheUploadedMedia, fitsUploadedMediaCache, inMemoryBlob } from "./utils/UploadedMediaCache";
import { canStripFileMetadata, stripFileMetadata } from "./utils/media/stripFileMetadata";
import { MetadataStripError } from "./utils/media/MetadataStripError";
import { askToRetryGalleryUpload } from "./utils/media/askToRetryGalleryUpload";
import { type GalleryUploadChoice, GalleryUploadViewModel } from "./viewmodels/room/GalleryUploadViewModel";
import { LocalRoom } from "./models/LocalRoom";
import {
    canSendInGallery,
    contentSize,
    type GalleryCaption,
    type GalleryItemContent,
    makeGalleryCaption,
    makeGalleryContent,
    makeSingleItemContent,
    maxGalleryContentSize,
    splitGalleryItems,
} from "./utils/media/galleryContent";

export class UploadCanceledError extends Error {}
export class UploadFailedError extends Error {
    public constructor(cause: any) {
        super();
        this.cause = cause;
    }
}

/**
 * The media of a file uploaded by {@link ContentMessages.uploadMedia}, as the parts of a media message describing it.
 */
interface UploadedMedia {
    msgtype: MsgType.Image | MsgType.Audio | MsgType.Video | MsgType.File;
    info: Partial<MediaEventInfo>;
    /** The location of the media if it is encrypted. */
    file?: EncryptedFile;
    /** The location of the media if it is not encrypted. */
    url?: string;
}

/**
 * An item of a gallery that failed to upload.
 */
interface GalleryItemFailure {
    /** The index of the item in the gallery. */
    index: number;
    /** The error it failed with. */
    error: unknown;
}

/** Unwrap UploadFailedError to get the underlying error. */
function uploadErrorCause(error: unknown): unknown {
    return error instanceof UploadFailedError && error.cause ? error.cause : error;
}

/** Whether an upload failed because the file was too big, or upset the server in some way. */
function isTooLargeError(error: unknown): boolean {
    const cause = uploadErrorCause(error);
    return cause instanceof HTTPError && cause.httpStatus === 413;
}

/** Whether a file wasn't uploaded because its metadata couldn't be removed. */
function isMetadataStripError(error: unknown): boolean {
    return uploadErrorCause(error) instanceof MetadataStripError;
}

/**
 * Describes why a file failed to upload.
 *
 * @param fileName - The name of the file, as shown to the user.
 * @param error - The error it failed with.
 */
function uploadFailureDescription(fileName: string, error: unknown): string {
    if (isTooLargeError(error)) return _t("upload_failed_size", { fileName });
    if (isMetadataStripError(error)) {
        return _t("upload_failed_metadata", { fileName, option: _t("upload_file|strip_metadata") });
    }
    return _t("upload_failed_generic", { fileName });
}

/**
 * Describes why items of a gallery failed to upload. A single item is described as a file of its own, as it is sent
 * as a message of its own.
 *
 * @param files - The files of the gallery.
 * @param failures - The items that failed to upload.
 */
function galleryUploadFailureDescription(files: File[], failures: GalleryItemFailure[]): string {
    if (files.length === 1) {
        return uploadFailureDescription(files[0].name || _t("common|attachment"), failures[0].error);
    }

    const count = failures.length;
    if (failures.every((failure) => isTooLargeError(failure.error))) {
        // Nothing else was uploaded, so there is nothing left to send
        if (count === files.length) return _t("upload_file|gallery_upload_failed_size_all", { count });
        return _t("upload_file|gallery_upload_failed_size", { count });
    }
    if (failures.every((failure) => isMetadataStripError(failure.error))) {
        return _t("upload_file|gallery_upload_failed_metadata", { count });
    }
    if (failures.some((failure) => isMetadataStripError(failure.error))) {
        return _t("upload_file|gallery_upload_failed_some_metadata", { count });
    }
    return _t("upload_file|gallery_upload_failed", { count });
}

interface IMediaConfig {
    "m.upload.size"?: number;
}

/**
 * Load a file into a newly created image element.
 *
 * @param {File} imageFile The file to load in an image element.
 * @returns {Promise} A promise that resolves with the html image element.
 */
async function loadImageElement(imageFile: File): Promise<{
    width: number;
    height: number;
    img: HTMLImageElement;
}> {
    // Load the file into an html element
    const img = new Image();
    const objectUrl = URL.createObjectURL(imageFile);
    const imgPromise = new Promise((resolve, reject) => {
        img.onload = function (): void {
            URL.revokeObjectURL(objectUrl);
            resolve(img);
        };
        img.onerror = function (e): void {
            reject(e);
        };
    });
    img.src = objectUrl;

    // check for hi-dpi PNGs and fudge display resolution as needed.
    // this is mainly needed for macOS screencaps
    const parsePromise = imageFile.type === "image/png" ? blobIsHiDpiPng(imageFile) : Promise.resolve(false);

    const [hidpi] = await Promise.all([parsePromise, imgPromise]);
    const width = hidpi ? img.width >> 1 : img.width;
    const height = hidpi ? img.height >> 1 : img.height;
    return { width, height, img };
}

// Minimum size for image files before we generate a thumbnail for them.
const IMAGE_SIZE_THRESHOLD_THUMBNAIL = 1 << 15; // 32KB
// Minimum size improvement for image thumbnails, if both are not met then don't bother uploading thumbnail.
const IMAGE_THUMBNAIL_MIN_REDUCTION_SIZE = 1 << 16; // 1MB
const IMAGE_THUMBNAIL_MIN_REDUCTION_PERCENT = 0.1; // 10%
// We don't apply these thresholds to video thumbnails as a poster image is always useful
// and videos tend to be much larger.

// How many items of a gallery to upload at once.
const GALLERY_UPLOAD_CONCURRENCY = 3;

// Image mime types for which to always include a thumbnail for even if it is larger than the input for wider support.
const ALWAYS_INCLUDE_THUMBNAIL = ["image/avif", "image/webp", "image/svg+xml"];

/**
 * Read the metadata for an image file and create and upload a thumbnail of the image.
 *
 * @param {MatrixClient} matrixClient A matrixClient to upload the thumbnail with.
 * @param {String} roomId The ID of the room the image will be uploaded in.
 * @param {File} imageFile The image to read and thumbnail.
 * @returns {Promise} A promise that resolves with the attachment info.
 */
async function infoForImageFile(matrixClient: MatrixClient, roomId: string, imageFile: File): Promise<ImageInfo> {
    let thumbnailType = "image/png";
    if (imageFile.type === "image/jpeg") {
        thumbnailType = "image/jpeg";
    }

    // We don't await this immediately so it can happen in the background
    const isAnimatedPromise = blobIsAnimated(imageFile);

    const imageElement = await loadImageElement(imageFile);

    const result = await createThumbnail(imageElement.img, imageElement.width, imageElement.height, thumbnailType);
    const imageInfo = result.info;

    const isAnimated = await isAnimatedPromise;
    if (isAnimated !== undefined) {
        imageInfo.is_animated = isAnimated;
        // Also send the unstable field from MSC4230 for clients which do not read the stable one yet
        imageInfo["org.matrix.msc4230.is_animated"] = isAnimated;
    }

    // For lesser supported image types, always include the thumbnail even if it is larger
    if (!ALWAYS_INCLUDE_THUMBNAIL.includes(imageFile.type)) {
        // we do all sizing checks here because we still rely on thumbnail generation for making a blurhash from.
        const sizeDifference = imageFile.size - imageInfo.thumbnail_info!.size!;
        if (
            // image is small enough already
            imageFile.size <= IMAGE_SIZE_THRESHOLD_THUMBNAIL ||
            // thumbnail is not sufficiently smaller than original
            (sizeDifference <= IMAGE_THUMBNAIL_MIN_REDUCTION_SIZE &&
                sizeDifference <= imageFile.size * IMAGE_THUMBNAIL_MIN_REDUCTION_PERCENT)
        ) {
            delete imageInfo["thumbnail_info"];
            return imageInfo;
        }
    }

    const uploadResult = await uploadFile(matrixClient, roomId, result.thumbnail);

    imageInfo["thumbnail_url"] = uploadResult.url;
    imageInfo["thumbnail_file"] = uploadResult.file;
    return imageInfo;
}

/**
 * Load a file into a newly created audio element and load the metadata
 *
 * @param {File} audioFile The file to load in an audio element.
 * @returns {Promise} A promise that resolves with the audio element.
 */
function loadAudioElement(audioFile: File): Promise<HTMLAudioElement> {
    return new Promise((resolve, reject) => {
        // Load the file into a html element
        const audio = document.createElement("audio");
        audio.preload = "metadata";
        audio.muted = true;

        const reader = new FileReader();

        reader.onload = function (ev): void {
            audio.onloadedmetadata = async function (): Promise<void> {
                resolve(audio);
            };
            audio.onerror = function (e): void {
                reject(e);
            };

            audio.src = ev.target?.result as string;
        };
        reader.onerror = function (e): void {
            reject(e);
        };
        reader.readAsDataURL(audioFile);
    });
}

/**
 * Read the metadata for an audio file.
 *
 * @param {File} audioFile The audio to read.
 * @returns {Promise} A promise that resolves with the attachment info.
 */
async function infoForAudioFile(audioFile: File): Promise<AudioInfo> {
    const audio = await loadAudioElement(audioFile);
    return { duration: Math.ceil(audio.duration * 1000) };
}

/**
 * Load a file into a newly created video element and pull some strings
 * in an attempt to guarantee the first frame will be showing.
 *
 * @param {File} videoFile The file to load in a video element.
 * @returns {Promise} A promise that resolves with the video element.
 */
function loadVideoElement(videoFile: File): Promise<HTMLVideoElement> {
    return new Promise((resolve, reject) => {
        // Load the file into a html element
        const video = document.createElement("video");
        video.preload = "metadata";
        video.playsInline = true;
        video.muted = true;

        const reader = new FileReader();

        reader.onload = function (ev): void {
            // Wait until we have enough data to thumbnail the first frame.
            video.onloadeddata = async function (): Promise<void> {
                resolve(video);
                video.pause();
            };
            video.onerror = function (e): void {
                reject(e);
            };

            let dataUrl = ev.target?.result as string;
            // Chrome chokes on quicktime but likes mp4, and `file.type` is
            // read only, so do this horrible hack to unbreak quicktime
            if (dataUrl?.startsWith("data:video/quicktime;")) {
                dataUrl = dataUrl.replace("data:video/quicktime;", "data:video/mp4;");
            }

            video.src = dataUrl;
            video.load();
            void video.play();
        };
        reader.onerror = function (e): void {
            reject(e);
        };
        reader.readAsDataURL(videoFile);
    });
}

/**
 * Read the metadata for a video file and create and upload a thumbnail of the video.
 *
 * @param {MatrixClient} matrixClient A matrixClient to upload the thumbnail with.
 * @param {String} roomId The ID of the room the video will be uploaded to.
 * @param {File} videoFile The video to read and thumbnail.
 * @returns {Promise} A promise that resolves with the attachment info.
 */
function infoForVideoFile(matrixClient: MatrixClient, roomId: string, videoFile: File): Promise<VideoInfo> {
    const thumbnailType = "image/jpeg";

    const videoInfo: VideoInfo = {};
    return loadVideoElement(videoFile)
        .then((video) => {
            videoInfo.duration = Math.ceil(video.duration * 1000);
            return createThumbnail(video, video.videoWidth, video.videoHeight, thumbnailType);
        })
        .then((result) => {
            Object.assign(videoInfo, result.info);
            return uploadFile(matrixClient, roomId, result.thumbnail);
        })
        .then((result) => {
            videoInfo.thumbnail_url = result.url;
            videoInfo.thumbnail_file = result.file;
            return videoInfo;
        });
}

/**
 * Read the file as an ArrayBuffer.
 * @param {File} file The file to read
 * @returns {Promise} A promise that resolves with an ArrayBuffer when the file
 *   is read.
 */
function readFileAsArrayBuffer(file: File | Blob): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = function (e): void {
            resolve(e.target?.result as ArrayBuffer);
        };
        reader.onerror = function (e): void {
            reject(e);
        };
        reader.readAsArrayBuffer(file);
    });
}

/**
 * Upload the file to the content repository.
 * If the room is encrypted then encrypt the file before uploading.
 *
 * @param {MatrixClient} matrixClient The matrix client to upload the file with.
 * @param {String} roomId The ID of the room being uploaded to.
 * @param {File} file The file to upload.
 * @param {Function?} progressHandler optional callback to be called when a chunk of
 *    data is uploaded.
 * @param {AbortController?} controller optional abortController to use for this upload.
 * @returns {Promise} A promise that resolves with an object.
 *  If the file is unencrypted then the object will have a "url" key.
 *  If the file is encrypted then the object will have a "file" key.
 */
export async function uploadFile(
    matrixClient: MatrixClient,
    roomId: string,
    file: File | Blob,
    progressHandler?: UploadOpts["progressHandler"],
    controller?: AbortController,
): Promise<{ url?: string; file?: EncryptedFile }> {
    const abortController = controller ?? new AbortController();

    // If the room is encrypted then encrypt the file before uploading it.
    if (await matrixClient.getCrypto()?.isEncryptionEnabledInRoom(roomId)) {
        // First read the file into memory.
        const data = await readFileAsArrayBuffer(file);
        if (abortController.signal.aborted) throw new UploadCanceledError();

        // Then encrypt the file.
        const encryptResult = await encrypt.encryptAttachment(data);
        if (abortController.signal.aborted) throw new UploadCanceledError();

        // Pass the encrypted data as a Blob to the uploader.
        const blob = new Blob([encryptResult.data]);

        let url: string;
        try {
            ({ content_uri: url } = await matrixClient.uploadContent(blob, {
                progressHandler,
                abortController,
                includeFilename: false,
                type: "application/octet-stream",
            }));
        } catch (e) {
            if (abortController.signal.aborted) throw new UploadCanceledError();
            console.error("Failed to upload file", e);
            throw new UploadFailedError(e);
        }
        if (abortController.signal.aborted) throw new UploadCanceledError();

        // Keep the plaintext already read into memory rather than the file it came from.
        if (fitsUploadedMediaCache(file.size)) cacheUploadedMedia(url, inMemoryBlob(data, file.type));

        // If the attachment is encrypted then bundle the URL along with the information
        // needed to decrypt the attachment and add it under a file key.
        return {
            file: {
                ...encryptResult.info,
                url,
            } as EncryptedFile,
        };
    } else {
        // Read a file small enough to be cached into memory first, so that what is cached is exactly what
        // was uploaded and stays readable after the file changes on disk.
        const copy = fitsUploadedMediaCache(file.size)
            ? inMemoryBlob(await readFileAsArrayBuffer(file), file.type)
            : undefined;
        if (abortController.signal.aborted) throw new UploadCanceledError();

        let url: string;
        try {
            ({ content_uri: url } = await matrixClient.uploadContent(copy ?? file, {
                progressHandler,
                abortController,
                // The in-memory copy has no name of its own, so pass the file's on.
                name: file instanceof File ? file.name : undefined,
            }));
        } catch (e) {
            if (abortController.signal.aborted) throw new UploadCanceledError();
            console.error("Failed to upload file", e);
            throw new UploadFailedError(e);
        }
        if (abortController.signal.aborted) throw new UploadCanceledError();
        if (copy) cacheUploadedMedia(url, copy);
        // If the attachment isn't encrypted then include the URL directly.
        return { url };
    }
}

export default class ContentMessages {
    private inprogress: RoomUpload[] = [];
    private mediaConfig: IMediaConfig | null = null;

    public sendStickerContentToRoom(
        url: string,
        roomId: string,
        threadId: string | null,
        info: ImageInfo,
        text: string,
        matrixClient: MatrixClient,
    ): Promise<ISendEventResponse> {
        return doMaybeLocalRoomAction(
            roomId,
            (actualRoomId: string) => matrixClient.sendStickerMessage(actualRoomId, threadId, url, info, text),
            matrixClient,
        ).catch((e) => {
            logger.warn(`Failed to send content with URL ${url} to room ${roomId}`, e);
            throw e;
        });
    }

    public getUploadLimit(): number | null {
        return this.mediaConfig?.["m.upload.size"] ?? null;
    }

    /**
     * Sends a list of files to a room.
     * @param files - The files to send.
     * @param roomId - The ID of the room to send the files to.
     * @param relation - The relation to the event being replied to.
     * @param replyToEvent - The event being replied to, if any.
     * @param matrixClient - The Matrix client to use for sending the files.
     * @param context - The context in which the files are being sent.
     * @returns A promise that resolves when the files have been sent.
     */
    public async sendContentListToRoom(
        files: File[],
        roomId: string,
        relation: IEventRelation | undefined,
        replyToEvent: MatrixEvent | undefined,
        matrixClient: MatrixClient,
        context = TimelineRenderingType.Room,
    ): Promise<void> {
        if (matrixClient.isGuest()) {
            dis.dispatch({ action: "require_registration" });
            return;
        }

        if (!this.mediaConfig) {
            // hot-path optimization to not flash a spinner if we don't need to
            const modal = Modal.createDialog(Spinner, undefined, "mx_Dialog_spinner");
            await Promise.race([this.ensureMediaConfigFetched(matrixClient), modal.finished]);
            if (!this.mediaConfig) {
                // User cancelled by clicking away on the spinner
                return;
            } else {
                modal.close();
            }
        }

        const tooBigFiles: File[] = [];
        const okFiles: File[] = [];

        for (const file of files) {
            if (this.isFileSizeAcceptable(file)) {
                okFiles.push(file);
            } else {
                tooBigFiles.push(file);
            }
        }

        if (tooBigFiles.length > 0) {
            const { finished } = Modal.createDialog(UploadFailureDialog, {
                badFiles: tooBigFiles,
                totalFiles: files.length,
                contentMessages: this,
            });
            const [shouldContinue] = await finished;
            if (!shouldContinue) return;
        }

        let uploadAll = false;
        let stripMetadata = SettingsStore.getValue("feature_strip_upload_metadata");
        const offerGalleries = SettingsStore.getValue("feature_send_galleries");
        // Promise to complete before sending next file into room, used for synchronisation of file-sending
        // to match the order the files were specified in
        let promBefore: Promise<any> = Promise.resolve();
        const sentFileTypes: string[] = [];
        // The files left to confirm, without those already sent in a gallery
        let toConfirm = okFiles;
        for (let i = 0; i < toConfirm.length; ++i) {
            const file = toConfirm[i];
            const loopPromiseBefore = promBefore;

            if (!uploadAll) {
                // Offer to send this file and the images and videos after it as one gallery
                const galleryFiles =
                    offerGalleries && canSendInGallery(file) ? toConfirm.slice(i).filter(canSendInGallery) : [];
                const { finished } = Modal.createDialog(UploadConfirmDialog, {
                    file,
                    currentIndex: i,
                    totalFiles: toConfirm.length,
                    galleryFileCount: galleryFiles.length,
                });
                const [shouldContinue, shouldUploadAll, shouldStripMetadata, sendAsGallery] = await finished;
                if (!shouldContinue) break;
                if (sendAsGallery) {
                    const choice = await this.previewGallery(
                        galleryFiles,
                        toConfirm.length - i - galleryFiles.length,
                        shouldStripMetadata,
                        roomId,
                        matrixClient,
                    );
                    if (!choice) break;
                    if (choice !== "back") {
                        if (choice.stripMetadata !== undefined) stripMetadata = choice.stripMetadata;
                        sentFileTypes.push(...choice.files.map((file) => file.type.split("/")[0]));
                        const stripGallery = stripMetadata;
                        promBefore = doMaybeLocalRoomAction(
                            roomId,
                            (actualRoomId) =>
                                this.sendGalleryToRoom(
                                    choice.files,
                                    actualRoomId,
                                    relation,
                                    matrixClient,
                                    replyToEvent,
                                    loopPromiseBefore,
                                    stripGallery,
                                    choice.caption,
                                ),
                            matrixClient,
                        );
                        // Carry on with the other files, as the images and videos are sent or were removed
                        toConfirm = [
                            ...toConfirm.slice(0, i),
                            ...toConfirm.slice(i).filter((f) => !galleryFiles.includes(f)),
                        ];
                    }
                    // Confirm the file now at this position, which is the same file after going back
                    --i;
                    continue;
                }
                if (shouldUploadAll) {
                    uploadAll = true;
                }
                if (shouldStripMetadata !== undefined) {
                    stripMetadata = shouldStripMetadata;
                }
            }
            sentFileTypes.push(file.type.split("/")[0]);
            // Capture the choice for this file, as the send may run after later dialogs have changed it.
            const stripThisFile = stripMetadata;

            promBefore = doMaybeLocalRoomAction(
                roomId,
                (actualRoomId) =>
                    this.sendContentToRoom(
                        file,
                        actualRoomId,
                        relation,
                        matrixClient,
                        replyToEvent ?? undefined,
                        loopPromiseBefore,
                        stripThisFile,
                    ),
                matrixClient,
            );
        }
        if (sentFileTypes.length) {
            // Find the most common type.
            const [type] = sentFileTypes.sort(
                (a, b) => sentFileTypes.filter((v) => v === b).length - sentFileTypes.filter((v) => v === a).length,
            );
            PosthogAnalytics.instance.trackEvent<AttachmentSend>({
                eventName: "AttachmentSend",
                isReply: !!replyToEvent,
                inThread: relation?.rel_type === "m.thread",
                count: sentFileTypes.length,
                kind: "local",
                type,
            });
        } else {
            PosthogAnalytics.instance.trackEvent<AttachmentCancel>({
                eventName: "AttachmentCancel",
                isReply: !!replyToEvent,
                inThread: relation?.rel_type === "m.thread",
                kind: "local",
                stage: "Confirmation",
            });
        }

        if (replyToEvent) {
            // Clear event being replied to
            dis.dispatch({
                action: "reply_to_event",
                event: null,
                context,
            });
        }

        // Focus the correct composer
        dis.dispatch({
            action: Action.FocusSendMessageComposer,
            context,
        });
    }

    /**
     * Shows the preview of images and videos about to be sent as one gallery, where the user can remove any of them
     * and add a caption.
     *
     * @param files - The images and videos, in order.
     * @param otherFileCount - How many other attached files are sent as messages of their own.
     * @param stripMetadata - Whether the user chose to remove metadata before, if they were offered the choice.
     * @param roomId - The ID of the room the gallery is sent to.
     * @param matrixClient - The client to send with.
     * @returns What to send, `"back"` to send the files one by one, or undefined if the user cancelled.
     */
    private async previewGallery(
        files: File[],
        otherFileCount: number,
        stripMetadata: boolean | undefined,
        roomId: string,
        matrixClient: MatrixClient,
    ): Promise<GalleryUploadChoice | "back" | undefined> {
        const offerMetadataChoice =
            SettingsStore.getValue("feature_strip_upload_metadata") &&
            files.some((file) => canStripFileMetadata(file.type));
        const room = matrixClient.getRoom(roomId);
        // A room that isn't created yet knows whether it will be encrypted
        const encrypted =
            room instanceof LocalRoom
                ? room.encrypted
                : !!(await matrixClient.getCrypto()?.isEncryptionEnabledInRoom(roomId));

        // The view model outlives the dialog, which is unmounted while another dialog is shown on top of it
        const vm = new GalleryUploadViewModel({
            files,
            otherFileCount,
            stripMetadata: offerMetadataChoice ? (stripMetadata ?? true) : undefined,
            encrypted,
            onFinished: (choice) => modal.close(choice),
        });
        const modal = Modal.createDialog(UploadGalleryDialog, { vm });
        try {
            const [choice] = await modal.finished;
            return choice;
        } finally {
            vm.dispose();
        }
    }

    public getCurrentUploads(relation?: IEventRelation): RoomUpload[] {
        return this.inprogress.filter((roomUpload) => {
            const noRelation = !relation && !roomUpload.relation;
            const matchingRelation =
                relation &&
                roomUpload.relation &&
                relation.rel_type === roomUpload.relation.rel_type &&
                relation.event_id === roomUpload.relation.event_id;

            return (noRelation || matchingRelation) && !roomUpload.cancelled;
        });
    }

    public cancelUpload(upload: RoomUpload): void {
        upload.abort();
        dis.dispatch<UploadCanceledPayload>({ action: Action.UploadCanceled, upload });
    }

    /**
     * Uploads a file and sends it to a room as a message.
     *
     * @param stripMetadata - whether to remove metadata such as location from images, video and audio first.
     *     If it cannot be removed then the file is not sent. Defaults to whether the labs feature is enabled.
     */
    public async sendContentToRoom(
        file: File,
        roomId: string,
        relation: IEventRelation | undefined,
        matrixClient: MatrixClient,
        replyToEvent: MatrixEvent | undefined,
        promBefore?: Promise<any>,
        stripMetadata: boolean = SettingsStore.getValue("feature_strip_upload_metadata"),
    ): Promise<void> {
        const fileName = file.name || _t("common|attachment");
        const content: Omit<MediaEventContent, "info"> & { info: Partial<MediaEventInfo> } = {
            body: fileName,
            info: {
                size: file.size,
            },
            msgtype: MsgType.File, // set more specifically later
        };

        // Attach mentions, which really only applies if there's a replyToEvent.
        attachMentions(matrixClient.getSafeUserId(), content, null, replyToEvent);
        attachRelation(content, relation);
        if (replyToEvent) {
            addReplyToMessageContent(content, replyToEvent);
        }

        if (SettingsStore.getValue("Performance.addSendMessageTimingMetadata")) {
            decorateStartSendingTime(content);
        }

        // if we have a mime type for the file, add it to the message metadata
        if (file.type) {
            content.info.mimetype = file.type;
        }

        const upload = new RoomUpload(roomId, fileName, relation, file.size);
        this.inprogress.push(upload);
        dis.dispatch<UploadStartedPayload>({ action: Action.UploadStarted, upload });

        function onProgress(progress: UploadProgress): void {
            upload.onProgress(progress);
            dis.dispatch<UploadProgressPayload>({ action: Action.UploadProgress, upload });
        }

        try {
            const media = await this.uploadMedia(file, roomId, matrixClient, upload, onProgress, stripMetadata);
            content.msgtype = media.msgtype;
            Object.assign(content.info, media.info);
            content.file = media.file;
            content.url = media.url;

            if (upload.cancelled) throw new UploadCanceledError();
            // Await previous message being sent into the room
            if (promBefore) await promBefore;

            if (upload.cancelled) throw new UploadCanceledError();
            const threadId = relation?.rel_type === THREAD_RELATION_TYPE.name ? relation.event_id : null;

            const response = await matrixClient.sendMessage(roomId, threadId ?? null, content as MediaEventContent);

            if (SettingsStore.getValue("Performance.addSendMessageTimingMetadata")) {
                sendRoundTripMetric(matrixClient, roomId, response.event_id);
            }

            dis.dispatch<UploadFinishedPayload>({ action: Action.UploadFinished, upload });
            dis.dispatch({ action: "message_sent" });
        } catch (error) {
            // The file was too big or upset the server in some way:
            // clear the media size limit so we fetch it again next time we try to upload
            if (isTooLargeError(error)) {
                this.mediaConfig = null;
            }

            if (!upload.cancelled) {
                Modal.createDialog(ErrorDialog, {
                    title: _t("upload_failed_title"),
                    description: uploadFailureDescription(upload.fileName, error),
                });
                dis.dispatch<UploadErrorPayload>({ action: Action.UploadFailed, upload, error });
            }
        } finally {
            removeElement(this.inprogress, (e) => e === upload);
        }
    }

    /**
     * Uploads images and videos and sends them to a room as one gallery message (MSC4274), with a caption.
     *
     * The items are shown as one upload, whose progress is that of all of them. If any item fails to upload, the user
     * can try again, which uploads only the items not uploaded yet, or send the gallery without the items that failed.
     * Items too many for one gallery, or too big for one event between them, are sent as several galleries. A single
     * item is sent as a message of its own, as is any item that can't be read as an image or video.
     *
     * @param files - The images and videos to send, in order.
     * @param roomId - The ID of the room to send them to.
     * @param relation - The relation of the gallery, e.g. to a thread.
     * @param matrixClient - The client to send with.
     * @param replyToEvent - The event the gallery replies to, if any.
     * @param promBefore - A promise to wait for before sending, so that messages are sent in the order they were
     *     picked.
     * @param stripMetadata - Whether to remove metadata such as location from the files first. Files it cannot be
     *     removed from fail to upload, and the user can choose to send them with their metadata instead.
     * @param captionText - The caption as typed, read as markdown if the user sends messages as markdown.
     */
    public async sendGalleryToRoom(
        files: File[],
        roomId: string,
        relation: IEventRelation | undefined,
        matrixClient: MatrixClient,
        replyToEvent: MatrixEvent | undefined,
        promBefore?: Promise<unknown>,
        stripMetadata: boolean = SettingsStore.getValue("feature_strip_upload_metadata"),
        captionText = "",
    ): Promise<void> {
        let galleryFiles = files;
        // The items uploaded so far, kept so that trying again only uploads the rest
        let items: (GalleryItemContent | undefined)[] = files.map(() => undefined);
        // The files the user chose to send with their metadata, as it couldn't be removed
        const keepMetadata = new Set<File>();

        for (;;) {
            // A single item is sent as a message of its own, so it is named after its file
            const uploadName =
                galleryFiles.length === 1
                    ? galleryFiles[0].name || _t("common|attachment")
                    : _t("upload_file|gallery_upload_name", { count: galleryFiles.length });
            const totalSize = galleryFiles.reduce((size, file) => size + file.size, 0);
            const upload = new RoomUpload(roomId, uploadName, relation, totalSize);
            this.inprogress.push(upload);
            dis.dispatch<UploadStartedPayload>({ action: Action.UploadStarted, upload });

            let failures: GalleryItemFailure[];
            try {
                failures = await this.uploadGalleryItems(
                    galleryFiles,
                    items,
                    roomId,
                    matrixClient,
                    upload,
                    stripMetadata,
                    keepMetadata,
                );
                if (failures.length === 0) {
                    // Await previous message being sent into the room
                    if (promBefore) await promBefore;
                    if (upload.cancelled) throw new UploadCanceledError();
                    const sendFailure = await this.sendGalleryItems(
                        items as GalleryItemContent[],
                        makeGalleryCaption(captionText),
                        roomId,
                        relation,
                        matrixClient,
                        replyToEvent,
                        upload,
                    );
                    if (sendFailure) {
                        // The messages that failed wait in the room, where they can be sent again
                        Modal.createDialog(ErrorDialog, {
                            title: _t("upload_failed_title"),
                            description:
                                galleryFiles.length === 1
                                    ? _t("upload_failed_generic", { fileName: uploadName })
                                    : _t("upload_file|gallery_send_failed"),
                        });
                        dis.dispatch<UploadErrorPayload>({
                            action: Action.UploadFailed,
                            upload,
                            error: sendFailure.error,
                        });
                    } else {
                        dis.dispatch<UploadFinishedPayload>({ action: Action.UploadFinished, upload });
                    }
                    dis.dispatch({ action: "message_sent" });
                    return;
                }
            } catch (error) {
                if (!upload.cancelled) {
                    logger.warn("Failed to send a gallery", error);
                    Modal.createDialog(ErrorDialog, {
                        title: _t("upload_failed_title"),
                        description: _t("upload_failed_generic", { fileName: uploadName }),
                    });
                    dis.dispatch<UploadErrorPayload>({ action: Action.UploadFailed, upload, error });
                }
                return;
            } finally {
                removeElement(this.inprogress, (e) => e === upload);
            }

            dis.dispatch<UploadErrorPayload>({ action: Action.UploadFailed, upload, error: failures[0].error });
            const metadataFailures = failures.filter((failure) => isMetadataStripError(failure.error));
            const choice = await askToRetryGalleryUpload(galleryUploadFailureDescription(galleryFiles, failures), {
                // Items too big, or whose metadata can't be removed, fail the same way every time
                canRetry: failures.some(
                    (failure) => !isTooLargeError(failure.error) && !isMetadataStripError(failure.error),
                ),
                canKeepMetadata: metadataFailures.length > 0,
                // The gallery can be sent without the items that failed, if any other item was uploaded
                skipCount: failures.length < galleryFiles.length ? failures.length : 0,
            });
            if (choice === "keepMetadata") {
                for (const failure of metadataFailures) keepMetadata.add(galleryFiles[failure.index]);
            } else if (choice === "skip") {
                const failed = new Set(failures.map((failure) => failure.index));
                galleryFiles = galleryFiles.filter((_, index) => !failed.has(index));
                items = items.filter((_, index) => !failed.has(index));
            } else if (choice !== "retry") {
                return;
            }
        }
    }

    /**
     * Uploads the items of a gallery that are not uploaded yet, a few at a time.
     *
     * @param files - The files of the gallery.
     * @param items - The items uploaded so far, for each file. Filled in as each file is uploaded.
     * @param roomId - The ID of the room the gallery will be sent to.
     * @param matrixClient - The client to upload with.
     * @param upload - The upload of the gallery, whose progress is updated.
     * @param stripMetadata - Whether to remove metadata from the files first.
     * @param keepMetadata - Files to upload without removing their metadata, even if it is removed from the others.
     * @returns The items that failed to upload, in order, once the others have finished.
     * @throws UploadCanceledError if the upload was cancelled.
     */
    private async uploadGalleryItems(
        files: File[],
        items: (GalleryItemContent | undefined)[],
        roomId: string,
        matrixClient: MatrixClient,
        upload: RoomUpload,
        stripMetadata: boolean,
        keepMetadata: ReadonlySet<File>,
    ): Promise<GalleryItemFailure[]> {
        // The progress of each file, so that the upload shows the progress of all of them
        const loaded = files.map((file, index) => (items[index] ? file.size : 0));
        const totals = files.map((file) => file.size);
        const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
        const showProgress = (): void => {
            upload.onProgress({ loaded: sum(loaded), total: sum(totals) });
            dis.dispatch<UploadProgressPayload>({ action: Action.UploadProgress, upload });
        };
        const onProgress = (index: number, progress: UploadProgress): void => {
            loaded[index] = progress.loaded;
            totals[index] = progress.total;
            showProgress();
        };
        // When trying again, start from the items uploaded before
        showProgress();

        const pending = files.map((_, index) => index).filter((index) => !items[index]);
        const failures: GalleryItemFailure[] = [];
        const uploadNext = async (): Promise<void> => {
            for (let index = pending.shift(); index !== undefined; index = pending.shift()) {
                const file = files[index];
                try {
                    const media = await this.uploadMedia(
                        file,
                        roomId,
                        matrixClient,
                        upload,
                        (progress) => onProgress(index, progress),
                        stripMetadata && !keepMetadata.has(file),
                    );
                    items[index] = {
                        itemtype: media.msgtype,
                        body: file.name || _t("common|attachment"),
                        info: media.info,
                        ...(media.file ? { file: media.file } : { url: media.url }),
                    };
                } catch (e) {
                    if (upload.cancelled) throw new UploadCanceledError();
                    logger.warn(`Failed to upload gallery item ${index}`, e);
                    // The file was too big or upset the server in some way: clear the media size limit so we fetch
                    // it again next time we try to upload
                    if (isTooLargeError(e)) this.mediaConfig = null;
                    failures.push({ index, error: e });
                }
            }
        };
        await Promise.all(Array.from({ length: GALLERY_UPLOAD_CONCURRENCY }, uploadNext));
        if (upload.cancelled) throw new UploadCanceledError();
        return failures.sort((a, b) => a.index - b.index);
    }

    /**
     * Sends uploaded gallery items to a room, as as many galleries as needed to fit them all. An item that couldn't
     * be read as an image or video is sent as a message of its own, as a gallery holding it is shown as a list.
     *
     * Every message is sent even if one before it fails to send, so that those that fail wait in the room, in order,
     * to be sent again.
     *
     * @returns The error of the first message that failed to send, or undefined if every message was sent.
     * @throws UploadCanceledError if the upload was cancelled before every message was sent.
     */
    private async sendGalleryItems(
        items: GalleryItemContent[],
        caption: GalleryCaption | undefined,
        roomId: string,
        relation: IEventRelation | undefined,
        matrixClient: MatrixClient,
        replyToEvent: MatrixEvent | undefined,
        upload: RoomUpload,
    ): Promise<{ error: unknown } | undefined> {
        const makeContent = (group: GalleryItemContent[], groupCaption?: GalleryCaption): IContent => {
            const content =
                group.length === 1
                    ? makeSingleItemContent(group[0], groupCaption)
                    : makeGalleryContent(group, groupCaption);
            attachMentions(matrixClient.getSafeUserId(), content, null, replyToEvent);
            attachRelation(content, relation);
            if (replyToEvent) addReplyToMessageContent(content, replyToEvent);
            return content;
        };

        const media = items.filter((item) => item.itemtype !== MsgType.File);
        const otherFiles = items.filter((item) => item.itemtype === MsgType.File);
        const maxSize = maxGalleryContentSize(!!(await matrixClient.getCrypto()?.isEncryptionEnabledInRoom(roomId)));
        // Every gallery is measured with the caption, which only the first message gets
        const groups = [
            ...splitGalleryItems(media, (group) => contentSize(makeContent(group, caption)) <= maxSize),
            ...otherFiles.map((item) => [item]),
        ];
        const threadId = relation?.rel_type === THREAD_RELATION_TYPE.name ? relation.event_id : null;

        let failure: { error: unknown } | undefined;
        for (const [index, group] of groups.entries()) {
            if (upload.cancelled) throw new UploadCanceledError();
            const content = makeContent(group, index === 0 ? caption : undefined);
            if (SettingsStore.getValue("Performance.addSendMessageTimingMetadata")) {
                decorateStartSendingTime(content);
            }
            try {
                // The SDK's types don't include gallery messages
                const response = await matrixClient.sendMessage(
                    roomId,
                    threadId ?? null,
                    content as unknown as RoomMessageEventContent,
                );
                if (SettingsStore.getValue("Performance.addSendMessageTimingMetadata")) {
                    sendRoundTripMetric(matrixClient, roomId, response.event_id);
                }
            } catch (error) {
                logger.warn("Failed to send part of a gallery", error);
                failure ??= { error };
            }
        }
        return failure;
    }

    /**
     * Uploads the media of a file, with its thumbnail if it has one, and reads the metadata to describe it.
     *
     * The msgtype is picked from the type of the file. If the file can't be read as that type, e.g. an image
     * which can't be thumbnailed, it is described as an `m.file` instead.
     *
     * @param file - The file to upload.
     * @param roomId - The ID of the room the file will be sent to, which decides whether it is encrypted.
     * @param matrixClient - The client to upload with.
     * @param upload - The upload the file belongs to, which cancels the upload when it is cancelled.
     * @param onProgress - Called as the file itself is uploaded.
     * @param stripMetadata - Whether to remove metadata such as location from the file first.
     * @returns The msgtype, info and location of the uploaded media.
     * @throws UploadCanceledError if the upload was cancelled.
     */
    private async uploadMedia(
        file: File,
        roomId: string,
        matrixClient: MatrixClient,
        upload: RoomUpload,
        onProgress: (progress: UploadProgress) => void,
        stripMetadata: boolean,
    ): Promise<UploadedMedia> {
        const info: Partial<MediaEventInfo> = { size: file.size };
        if (file.type) info.mimetype = file.type;
        let msgtype: UploadedMedia["msgtype"];

        if (stripMetadata) {
            // Fails rather than sending the original if the metadata can't be removed.
            file = await stripFileMetadata(file);
            info.size = file.size;
            if (upload.cancelled) throw new UploadCanceledError();
        }

        if (file.type.startsWith("image/")) {
            msgtype = MsgType.Image;
            try {
                const imageInfo = await infoForImageFile(matrixClient, roomId, file);
                Object.assign(info, imageInfo);
            } catch (e) {
                if (e instanceof UploadFailedError) {
                    // re-throw to main upload error handler
                    throw e;
                }
                // Otherwise we failed to thumbnail, fall back to uploading an m.file
                logger.error(`Expected file of type "${file.type}" to be an image, but got`, e);
                msgtype = MsgType.File;
            }
        } else if (file.type.startsWith("audio/")) {
            msgtype = MsgType.Audio;
            try {
                const audioInfo = await infoForAudioFile(file);
                Object.assign(info, audioInfo);
            } catch (e) {
                // Failed to process audio file, fall back to uploading an m.file
                logger.error(e);
                msgtype = MsgType.File;
            }
        } else if (file.type.startsWith("video/")) {
            msgtype = MsgType.Video;
            try {
                const videoInfo = await infoForVideoFile(matrixClient, roomId, file);
                Object.assign(info, videoInfo);
            } catch (e) {
                // Failed to thumbnail, fall back to uploading an m.file
                logger.error(e);
                msgtype = MsgType.File;
            }
        } else {
            msgtype = MsgType.File;
        }

        if (upload.cancelled) throw new UploadCanceledError();
        const result = await uploadFile(matrixClient, roomId, file, onProgress, upload.abortController);
        return { msgtype, info, file: result.file, url: result.url };
    }

    private isFileSizeAcceptable(file: File): boolean {
        if (this.mediaConfig?.["m.upload.size"] !== undefined && file.size > this.mediaConfig["m.upload.size"]) {
            return false;
        }
        return true;
    }

    private ensureMediaConfigFetched(matrixClient: MatrixClient): Promise<void> {
        if (this.mediaConfig !== null) return Promise.resolve();

        logger.log("[Media Config] Fetching");
        return matrixClient
            .getMediaConfig()
            .then((config) => {
                logger.log("[Media Config] Fetched config:", config);
                return config;
            })
            .catch(() => {
                // Media repo can't or won't report limits, so provide an empty object (no limits).
                logger.log("[Media Config] Could not fetch config, so not limiting uploads.");
                return {};
            })
            .then((config) => {
                this.mediaConfig = config;
            });
    }

    public static sharedInstance(): ContentMessages {
        if (window.mxContentMessages === undefined) {
            window.mxContentMessages = new ContentMessages();
        }
        return window.mxContentMessages;
    }
}
