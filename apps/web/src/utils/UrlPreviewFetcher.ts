/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { logger as rootLogger } from "matrix-js-sdk/src/logger";
import {
    ClientPrefix,
    type IPreviewUrlResponse,
    type MatrixClient,
    MatrixError,
    type MatrixEvent,
    Method,
} from "matrix-js-sdk/src/matrix";
import { decode } from "html-entities";

import type { UrlPreview } from "shared-types";
import { mediaFromMxc } from "../customisations/Media";
import { thumbHeight } from "../ImageUtils";
import { type BundledUrlPreview } from "../../@types/url-preview";
import { type EncryptedFile } from "matrix-js-sdk/src/types";
import { decryptFile } from "./DecryptFile";
import { type UrlPreviewApi as ModuleUrlPreviewApi } from "../modules/UrlPreviewApi";

const logger = rootLogger.getChild("UrlPreviewFetcher");

export const PREVIEW_WIDTH_PX = 478;
export const PREVIEW_HEIGHT_PX = 200;
export const MIN_PREVIEW_PX = 96;
export const MIN_IMAGE_SIZE_BYTES = 8192;

/** MSC4448: Preview URL site logos, see https://github.com/matrix-org/matrix-spec-proposals/pull/4448 */
const UNSTABLE_MSC4448_SITE_LOGO = "org.matrix.msc4448";
/** Servers send this when they use the stable MSC4448 names but aren't on the new spec version yet. */
const STABLE_MSC4448_SITE_LOGO = "org.matrix.msc4448.stable";

/**
 * Handles fetching and parsing URL previews.
 * Maintains a cache of previously fetched previews; call `clearCache` when
 * media visibility changes so images are re-fetched with the correct visibility.
 */
export class UrlPreviewFetcher {
    private readonly cache = new Map<string, UrlPreview>();
    // Map<the mxc:// url, the object url>
    private readonly decryptedObjectUrls = new Map<string, string>();

    public constructor(
        private readonly client: MatrixClient,
        private readonly previewRequestTs: number,
        private readonly showTooltips: boolean,
        private readonly previewModuleApi: ModuleUrlPreviewApi,
    ) {}

    public clearCache(): void {
        this.cache.clear();
        this.dispose();
    }

    public revokeObjectUrls(): void {
        this.decryptedObjectUrls.forEach((url) => URL.revokeObjectURL(url));
        this.decryptedObjectUrls.clear();
    }

    public dispose(): void {
        this.revokeObjectUrls();
    }

    /**
     * Parse a numeric value from OpenGraph. The OpenGraph spec defines all values as strings
     * although Synapse may return these values as numbers. To be compatible, test strings
     * and numbers.
     * @param value The numeric value
     * @returns A number if the value parsed correctly, or undefined otherwise.
     */
    private static getNumberFromOpenGraph(value: number | string | undefined): number | undefined {
        if (typeof value === "number") {
            return value;
        } else if (typeof value === "string" && value) {
            const i = Number.parseInt(value, 10);
            if (!Number.isNaN(i)) return i;
        }
        return undefined;
    }

    /**
     * Calculate the best possible title from an opengraph response.
     * @param response The opengraph response
     * @param link The link being used to preview.
     * @returns The title value.
     */
    private static getBaseMetadataFromResponse(
        response: IPreviewUrlResponse,
        link: string,
    ): Pick<UrlPreview, "title" | "description" | "siteName"> {
        let title =
            typeof response["og:title"] === "string" && response["og:title"].trim()
                ? response["og:title"].trim()
                : undefined;
        let description =
            typeof response["og:description"] === "string" && response["og:description"].trim()
                ? response["og:description"].trim()
                : undefined;
        const siteName =
            typeof response["og:site_name"] === "string" && response["og:site_name"].trim()
                ? response["og:site_name"].trim()
                : new URL(link).hostname;

        if (!title && description) {
            title = description;
            description = undefined;
        } else if (!title && siteName) {
            title = siteName;
        } else if (!title) {
            title = link;
        }

        if (description && description.toLowerCase() === siteName.toLowerCase()) {
            description = undefined;
        }

        return { title, description: description && decode(description), siteName };
    }

    /**
     * Calculate the best possible author from an opengraph response.
     * @param response The opengraph response
     * @returns The author value, or undefined if no valid author could be found.
     */
    private static getAuthorFromResponse(response: IPreviewUrlResponse): UrlPreview["author"] {
        let calculatedAuthor: string | undefined;
        if (response["og:type"] === "article") {
            if (typeof response["article:author"] === "string" && response["article:author"]) {
                calculatedAuthor = response["article:author"];
            }
        }
        if (typeof response["profile:username"] === "string" && response["profile:username"]) {
            calculatedAuthor = response["profile:username"];
        }
        if (calculatedAuthor && URL.canParse(calculatedAuthor)) {
            return undefined;
        }
        return calculatedAuthor;
    }

    /**
     * Calculate whether the provided image from the preview response is an full size preview or
     * a site icon.
     * @returns `true` if the image should be used as a preview, otherwise `false`
     */
    private static isImagePreview(width?: number, height?: number, bytes?: number): boolean {
        if (width && width < MIN_PREVIEW_PX) return false;
        if (height && height < MIN_PREVIEW_PX) return false;
        if (bytes && bytes < MIN_IMAGE_SIZE_BYTES) return false;
        return true;
    }

    /**
     * Determine the preview image from the URL preview response.
     * @param response - The preview response from the URL preview API.
     * @param loadMedia - Whether to load the media from the preview response.
     * @returns The preview image and site icon, if available.
     */
    private getPreviewImage(
        response: IPreviewUrlResponse,
        loadMedia: boolean,
    ): { image: UrlPreview["image"]; siteIcon?: string } {
        let image: UrlPreview["image"];
        let siteIcon: string | undefined;

        // MSC4448: if the server gives us a site logo, use it. It's better than guessing from the image size.
        const siteLogo = response["matrix:site_logo"] ?? response["msc4448:site_logo"];
        if (typeof siteLogo === "string" && loadMedia) {
            siteIcon = mediaFromMxc(siteLogo, this.client).srcHttp ?? undefined;
        }

        if (typeof response["og:image"] === "string" && loadMedia) {
            const mxcImageFull = response["og:image"];
            const media = mediaFromMxc(response["og:image"], this.client);
            const declaredHeight = UrlPreviewFetcher.getNumberFromOpenGraph(response["og:image:height"]);
            const declaredWidth = UrlPreviewFetcher.getNumberFromOpenGraph(response["og:image:width"]);
            const imageSize = UrlPreviewFetcher.getNumberFromOpenGraph(response["matrix:image:size"]);
            const alt = typeof response["og:image:alt"] === "string" ? response["og:image:alt"] : undefined;
            const imageType = typeof response["og:image:type"] === "string" ? response["og:image:type"] : undefined;

            if (UrlPreviewFetcher.isImagePreview(declaredWidth, declaredHeight, imageSize)) {
                // Scale the declared size down to fit the preview box, keeping the aspect ratio. An image of
                // unknown size is taken to fill the box.
                const height =
                    thumbHeight(declaredWidth, declaredHeight, PREVIEW_WIDTH_PX, PREVIEW_WIDTH_PX) ?? PREVIEW_WIDTH_PX;
                const width =
                    declaredWidth && declaredHeight
                        ? Math.floor((declaredWidth * height) / declaredHeight)
                        : PREVIEW_WIDTH_PX;
                const thumb = media.getThumbnailOfSourceHttp(PREVIEW_WIDTH_PX, PREVIEW_HEIGHT_PX, "scale");
                const playable = !!response["og:video"] || !!response["og:video:type"] || !!response["og:audio"];
                if (thumb) {
                    image = {
                        imageThumb: thumb,
                        imageFull: media.srcHttp ?? thumb,
                        mxcImageFull,
                        imageType,
                        width,
                        height,
                        fileSize: UrlPreviewFetcher.getNumberFromOpenGraph(response["matrix:image:size"]),
                        alt,
                        playable,
                    };
                }
            } else if (media.srcHttp && !siteIcon) {
                siteIcon = media.srcHttp;
            }
        }
        return { image, siteIcon };
    }

    /**
     * The query parameter that asks for MSC4448 site logos, or undefined if the server doesn't support them.
     * If the check fails, we treat it as unsupported so previews still work.
     */
    private async getSiteLogoParam(): Promise<Record<string, string> | undefined> {
        // Try the stable names first, then the unstable ones.
        // TODO: once MSC4448 is in a spec version, check for that version too and drop the unstable names.
        try {
            if (await this.client.doesServerSupportUnstableFeature(STABLE_MSC4448_SITE_LOGO)) {
                return { include: "matrix:site_logo" };
            }
            if (await this.client.doesServerSupportUnstableFeature(UNSTABLE_MSC4448_SITE_LOGO)) {
                return { msc4448_include: "msc4448:site_logo" };
            }
        } catch (error) {
            logger.debug("Could not check for MSC4448 support, not asking for site logos: ", error);
        }
        return undefined;
    }

    /**
     * Fetch the server's preview of a link, asking for its MSC4448 site logo when the server supports that.
     * The sdk's `getUrlPreview` cannot pass the extra parameter, so that case calls the endpoint directly, in
     * the same way the sdk does.
     * @param link The URL to preview.
     */
    private async getUrlPreview(link: string): Promise<IPreviewUrlResponse> {
        const siteLogoParam = await this.getSiteLogoParam();
        if (!siteLogoParam) {
            return this.client.getUrlPreview(link, this.previewRequestTs);
        }
        // As the sdk does: bucket the timestamp to the minute, and drop the fragment as it cannot affect the preview.
        const ts = Math.floor(this.previewRequestTs / 60000) * 60000;
        const url = new URL(link);
        url.hash = "";
        return this.client.http.authedRequest<IPreviewUrlResponse>(
            Method.Get,
            "/media/preview_url",
            { url: url.toString(), ts: ts.toString(), ...siteLogoParam },
            undefined,
            { prefix: ClientPrefix.V1, priority: "low" },
        );
    }

    /**
     * Fetch a preview for a single URL, returning a cached result if available.
     * @param link The URL to preview.
     * @param event The Matrix event to preview.
     * @param loadMedia Whether to include the preview image. Pass false when media is hidden.
     */
    public async fetchPreview(link: string, loadMedia: boolean, event?: MatrixEvent): Promise<UrlPreview | null> {
        const moduleResponse = await this.previewModuleApi.getPreview(link, event);
        if (moduleResponse) {
            return moduleResponse;
        }

        const cached = this.cache.get(link);
        if (cached) return cached;

        let response: IPreviewUrlResponse;
        try {
            response = await this.getUrlPreview(link);
        } catch (error) {
            if (error instanceof MatrixError && error.httpStatus === 404) {
                logger.debug("Failed to get URL preview: ", error);
            } else {
                logger.error("Failed to get URL preview: ", error);
            }
            return null;
        }

        const { title, description, siteName } = UrlPreviewFetcher.getBaseMetadataFromResponse(response, link);
        const author = UrlPreviewFetcher.getAuthorFromResponse(response);
        const hasImage = response["og:image"] && typeof response["og:image"] === "string";

        if (title === link && !hasImage) {
            return null;
        }

        const { image, siteIcon } = this.getPreviewImage(response, loadMedia);

        const result = {
            link,
            title,
            author,
            description,
            siteName,
            siteIcon,
            ogUrl: response["og:url"],
            showTooltipOnLink: !!(link !== title && this.showTooltips),
            image,
        } satisfies UrlPreview;
        this.cache.set(link, result);
        return result;
    }

    /**
     * Convert an MSC4095 URL preview bundle item to a UrlPreview.
     * This will load previews via the server if `single` only contains `matrix:matched_url`.
     *
     * @param single A single preview, in the stable format. Use `getBundledUrlPreviews` to read
     *               one from an event.
     * @param event The event the preview was bundled with. `matrix:matched_url` must appear
     *              within its body.
     * @param loadMedia Whether to include the preview image. Pass false when media is hidden.
     * @param allowServerFallback Whether an entry carrying only `matrix:matched_url` may be resolved by
     *                            asking the server. Pass false in encrypted rooms where the user
     *                            opted into bundled previews only, so no URL is leaked to it.
     */
    public async previewFromBundle(
        single: BundledUrlPreview,
        event: MatrixEvent,
        loadMedia = false,
        allowServerFallback = true,
    ): Promise<UrlPreview | null> {
        const matchedUrl = single["matrix:matched_url"];
        if (!URL.canParse(matchedUrl)) {
            return null;
        }
        const body = event.getContent().body;
        const modulePreview = await this.previewModuleApi.getPreview(matchedUrl, event);
        if (modulePreview) {
            return modulePreview;
        }
        const url = new URL(matchedUrl);
        if (url.protocol !== "http:" && url.protocol !== "https:")
            // Invalid protocol, skip.
            return null;

        if (!body.includes(matchedUrl)) return null;

        if (Object.keys(single).length === 1)
            // We ONLY have the matched URL, so request a preview.
            return allowServerFallback ? await this.fetchPreview(matchedUrl, loadMedia) : null;

        const preview: UrlPreview = {
            link: matchedUrl,
            title: single["og:title"] ?? matchedUrl,
            siteName: url.hostname,
            showTooltipOnLink: !!(matchedUrl !== single["og:title"] && this.showTooltips),
            description: single["og:description"],
            ogUrl: single["og:url"],
        };

        const encryptedImage = single["matrix:image:encrypted"];

        if (!encryptedImage && !single["og:image"]) return preview;

        // missing fields from the bundle because backend does provide it:
        // - siteName (can be computed)
        // - favicon
        // - media is a video or audio?

        // case: image is encrypted
        if (encryptedImage) {
            // Decrypting downloads the media eagerly, so only do it when media is visible.
            if (!loadMedia) return preview;

            const objectUrl = await this.decryptBundledImage(encryptedImage);
            if (objectUrl === null) return preview;

            preview.image = {
                imageThumb: objectUrl,
                imageFull: objectUrl,
                imageType: single["og:image:type"],
                mxcImageFull: encryptedImage.url,
                width: UrlPreviewFetcher.getNumberFromOpenGraph(single["og:image:width"]),
                height: UrlPreviewFetcher.getNumberFromOpenGraph(single["og:image:height"]),
                playable: false, // no way to know from bundle, so assume false
            };

            return preview;
        }

        // otherwise its a plain image url
        const media = mediaFromMxc(single["og:image"], this.client);
        const thumb = media.getThumbnailOfSourceHttp(PREVIEW_WIDTH_PX, PREVIEW_HEIGHT_PX, "scale");

        // cannot rule out the mxc:// url is malformed because
        // the sender can specify anything
        if (media.srcHttp === null || thumb === null) {
            return preview;
        }

        preview.image = {
            imageThumb: thumb,
            imageFull: media.srcHttp,
            imageType: single["og:image:type"],
            mxcImageFull: single["og:image"]!,
            width: UrlPreviewFetcher.getNumberFromOpenGraph(single["og:image:width"]),
            height: UrlPreviewFetcher.getNumberFromOpenGraph(single["og:image:height"]),
            playable: false, // assume false
        };

        return preview;
    }

    /**
     * Decrypt a bundled preview image, reusing the object URL of a previous decryption where possible.
     * @param encryptedFile The encrypted file from the bundle.
     * @returns The object URL of the decrypted image, or null if it could not be decrypted.
     */
    private async decryptBundledImage(encryptedFile: EncryptedFile): Promise<string | null> {
        const cached = this.decryptedObjectUrls.get(encryptedFile.url);
        if (cached) return cached;

        try {
            const blob = await decryptFile(encryptedFile);
            const objectUrl = URL.createObjectURL(blob);
            this.decryptedObjectUrls.set(encryptedFile.url, objectUrl);
            return objectUrl;
        } catch (e) {
            logger.error("Failed to decrypt bundled URL preview image: ", e);
            return null;
        }
    }
}
