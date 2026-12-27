/*
Copyright 2026 Johannes Camp jcamp@gmx.de
Copyright 2026 Keli Fancher

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    Direction,
    type EventTimeline,
    EventType,
    type MatrixClient,
    type MatrixEvent,
    MsgType,
} from "matrix-js-sdk/src/matrix";
import { type ImageContent } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";
import {
    BaseViewModel,
    type LightboxNavigationViewActions,
    type LightboxNavigationViewSnapshot,
} from "@element-hq/web-shared-components";

import { _t } from "../../languageHandler";
import { MediaEventHelper } from "../../utils/MediaEventHelper";
import { isMimeTypeAllowed } from "../../utils/blobs";
import { shouldImageFallbackToFileBody } from "../../utils/media/imageEvents";
import {
    getGalleryEventOfItem,
    getGalleryItemEvents,
    getMediaEventKey,
    isGalleryEvent,
} from "../../utils/media/galleryEvents";

/**
 * How many pages of history to fetch, at most, per "Previous" or "Next" when looking for an older or
 * newer image. The user can press the button again to look further.
 */
const MAX_PAGES_PER_STEP = 5;
const PAGE_SIZE = 50;

export interface LightboxNavigationViewModelProps {
    /**
     * Client used to load and paginate the timeline.
     */
    client: MatrixClient;
    /**
     * The `m.image` event the lightbox was opened on.
     */
    initialEvent: MatrixEvent;
    /**
     * URL the lightbox was opened with for the initial image. Shown until the image's own URL has
     * been resolved, and used for the initial image if it cannot be.
     */
    initialSrc: string;
}

export interface LightboxNavigationViewModelSnapshot extends LightboxNavigationViewSnapshot {
    /**
     * The image event currently shown.
     */
    currentEvent: MatrixEvent;
    /**
     * URL of the image currently shown, or null if it could not be loaded.
     */
    src: string | null;
    /**
     * Name of the image currently shown.
     */
    name: string;
}

function isImageEvent(ev: MatrixEvent): boolean {
    if (ev.isRedacted()) return false;
    if (ev.getType() !== EventType.RoomMessage) return false;

    const content = ev.getContent<ImageContent>();
    if (content?.msgtype !== MsgType.Image) return false;

    // Some events claim to be images but are rendered as files for security; those cannot be
    // navigated to as images. Shared with the image body so the two cannot drift apart.
    return !shouldImageFallbackToFileBody(content, Boolean(content.file));
}

function eventToName(ev: MatrixEvent): string {
    const content = ev.getContent<ImageContent>();
    return content?.body && content.body.length > 0 ? content.body : _t("common|attachment");
}

/**
 * Previous/next navigation for the image lightbox: which image is shown, and stepping to the
 * previous (older) and next (newer) image of the same timeline, fetching more history in either
 * direction when needed.
 *
 * The collection navigated is the images of the timeline the event was opened from: the room's
 * main timeline, or, for a reply inside a thread, that thread. Only `m.image` events are included
 * (an image thread root opened from the main timeline navigates the room's images), along with the
 * image items of gallery messages. Videos, files and other media are not part of the collection as
 * they never open in the lightbox.
 */
export class LightboxNavigationViewModel
    extends BaseViewModel<LightboxNavigationViewModelSnapshot, LightboxNavigationViewModelProps>
    implements LightboxNavigationViewActions
{
    /** The timeline holding the initial event, once loaded. */
    private timeline: EventTimeline | null = null;
    /** The known image events of the timeline and the newer timelines linked after it, oldest first. */
    private images: MatrixEvent[] = [];
    /** Whether the timeline may hold older history that has not been fetched yet. */
    private canPaginateBackwards = true;
    /** Whether newer history may follow that has not been fetched yet, e.g. when opened from an older point. */
    private canPaginateForwards = false;
    /** Helper resolving the URL of the current image. Destroying it revokes the URLs it created. */
    private mediaHelper: MediaEventHelper | null = null;

    public constructor(props: LightboxNavigationViewModelProps) {
        super(props, {
            currentEvent: props.initialEvent,
            src: props.initialSrc,
            name: eventToName(props.initialEvent),
            // Unknown until the timeline has loaded
            canGoToPrevious: false,
            canGoToNext: false,
            isNavigating: false,
        });

        this.disposables.track(() => {
            this.mediaHelper?.destroy();
            this.mediaHelper = null;
        });
    }

    /**
     * Start loading the initial image and the timeline around it. Call once the lightbox is shown.
     */
    public start(): void {
        // In development, React can call this on a view model it has already disposed
        if (this.isDisposed) return;
        this.resolveSrc(this.props.initialEvent).catch((e) => logger.error("Failed to load the lightbox image", e));
        this.loadTimeline().catch((e) => logger.error("Failed to load the timeline for the image lightbox", e));
    }

    public goToPrevious = async (): Promise<void> => {
        const { canGoToPrevious, isNavigating } = this.snapshot.current;
        if (!canGoToPrevious || isNavigating) return;

        const index = this.indexOfEvent(this.snapshot.current.currentEvent);
        if (index > 0) {
            this.showImage(this.images[index - 1]);
            return;
        }
        if (!this.timeline) return;

        // Look for an older image in the history not fetched yet
        this.snapshot.merge({ isNavigating: true });
        try {
            await this.showOlderImageFromHistory(this.timeline);
        } catch (e) {
            logger.error("Failed to load older history for the image lightbox", e);
        } finally {
            if (!this.isDisposed) {
                this.snapshot.merge({
                    isNavigating: false,
                    ...this.navigationState(this.snapshot.current.currentEvent),
                });
            }
        }
    };

    public goToNext = async (): Promise<void> => {
        const { canGoToNext, isNavigating } = this.snapshot.current;
        if (!canGoToNext || isNavigating) return;

        const index = this.indexOfEvent(this.snapshot.current.currentEvent);
        if (index < this.images.length - 1) {
            this.showImage(this.images[index + 1]);
            return;
        }

        // Look for a newer image in the history not fetched yet
        this.snapshot.merge({ isNavigating: true });
        try {
            await this.showNewerImageFromHistory();
        } catch (e) {
            logger.error("Failed to load newer history for the image lightbox", e);
        } finally {
            if (!this.isDisposed) {
                this.snapshot.merge({
                    isNavigating: false,
                    ...this.navigationState(this.snapshot.current.currentEvent),
                });
            }
        }
    };

    /**
     * Load the timeline holding the initial event, to find the images around it.
     */
    private async loadTimeline(): Promise<void> {
        const { client, initialEvent } = this.props;
        const roomId = initialEvent.getRoomId();
        const room = roomId ? client.getRoom(roomId) : null;
        const eventId = initialEvent.getId();

        // A reply inside a thread lives in the thread's timeline, not the room's, so navigate
        // the thread's images. A thread root is part of the main timeline and navigates the room.
        // A gallery item is not part of any timeline itself, so look at its gallery instead.
        const timelineEvent = getGalleryEventOfItem(initialEvent);
        const thread = timelineEvent.getThread();
        const timelineSet =
            thread && !timelineEvent.isThreadRoot ? thread.timelineSet : room?.getUnfilteredTimelineSet();

        let timeline: EventTimeline | null = null;
        if (timelineSet && eventId) {
            try {
                // Get a timeline that actually contains the event
                timeline = await client.getEventTimeline(timelineSet, eventId);
            } catch {
                // Fall back to the live timeline if the event's timeline cannot be obtained
                timeline = timelineSet.getLiveTimeline();
            }
            if (this.isDisposed) return;
        }

        this.timeline = timeline;
        this.images = this.readImages();
        this.canPaginateForwards = Boolean(this.newestTimeline()?.getPaginationToken(Direction.Forward));
        this.snapshot.merge(this.navigationState(this.snapshot.current.currentEvent));
    }

    /**
     * Fetch older history, a page at a time, until an image older than the current one turns up and
     * show it, the start of the history is reached, or {@link MAX_PAGES_PER_STEP} pages were fetched.
     */
    private async showOlderImageFromHistory(timeline: EventTimeline): Promise<void> {
        const currentEvent = this.snapshot.current.currentEvent;

        for (let page = 0; page < MAX_PAGES_PER_STEP && this.canPaginateBackwards; page++) {
            const hasMore = await this.props.client.paginateEventTimeline(timeline, {
                backwards: true,
                limit: PAGE_SIZE,
            });
            if (this.isDisposed) return;
            this.canPaginateBackwards = hasMore === true;

            const images = this.readImages();
            const index = this.indexOfEvent(currentEvent, images);
            // The current image fell out of the timeline: keep the known images and look further back
            if (index === -1) continue;

            this.images = images;
            if (index > 0) {
                this.showImage(images[index - 1]);
                return;
            }
        }
        // No older image was found yet; unless the start of the history was reached, another
        // "Previous" looks further back
    }

    /**
     * Fetch newer history, a page at a time, until an image newer than the current one turns up and
     * show it, the newest history is reached, or {@link MAX_PAGES_PER_STEP} pages were fetched.
     */
    private async showNewerImageFromHistory(): Promise<void> {
        const currentEvent = this.snapshot.current.currentEvent;

        for (let page = 0; page < MAX_PAGES_PER_STEP && this.canPaginateForwards; page++) {
            const newest = this.newestTimeline()!;
            const hasMore = await this.props.client.paginateEventTimeline(newest, {
                backwards: false,
                limit: PAGE_SIZE,
            });
            if (this.isDisposed) return;
            // Both are needed: reaching the newest events keeps the token but returns false, and meeting
            // an already loaded timeline returns true but clears the token
            this.canPaginateForwards =
                hasMore === true && Boolean(this.newestTimeline()?.getPaginationToken(Direction.Forward));

            this.images = this.readImages();
            const index = this.indexOfEvent(currentEvent);
            if (index >= 0 && index < this.images.length - 1) {
                this.showImage(this.images[index + 1]);
                return;
            }
        }
    }

    /**
     * The timeline holding the initial event, followed by the newer timelines linked after it.
     * Fetching newer history links the timeline to the next one once they meet, rather than adding
     * the events to it, so the newer images are in those timelines.
     */
    private timelines(): EventTimeline[] {
        const timelines: EventTimeline[] = [];
        for (let t = this.timeline; t; t = t.getNeighbouringTimeline(Direction.Forward)) {
            timelines.push(t);
        }
        return timelines;
    }

    private newestTimeline(): EventTimeline | undefined {
        return this.timelines().at(-1);
    }

    /** The images of {@link timelines}, oldest first, with the images of each gallery in gallery order. */
    private readImages(): MatrixEvent[] {
        return this.timelines()
            .flatMap((timeline) => timeline.getEvents())
            .flatMap((ev) => (isGalleryEvent(ev) ? getGalleryItemEvents(ev) : [ev]))
            .filter(isImageEvent);
    }

    /**
     * Position of an event among the given images.
     *
     * @param event - The event to look for.
     * @param images - The images to search. Defaults to the known images; {@link showOlderImageFromHistory}
     *     passes the freshly fetched images, to check them before they replace the known ones.
     * @returns The index of the event, or -1 if it is not among the images.
     */
    private indexOfEvent(event: MatrixEvent, images: MatrixEvent[] = this.images): number {
        // Items of a gallery share its event ID, so compare their keys instead
        const key = getMediaEventKey(event);
        return images.findIndex((ev) => getMediaEventKey(ev) === key);
    }

    private showImage(event: MatrixEvent): void {
        this.snapshot.merge({ currentEvent: event, name: eventToName(event), ...this.navigationState(event) });
        this.resolveSrc(event).catch((e) => logger.error("Failed to load the lightbox image", e));
    }

    /**
     * Which navigation buttons to offer for an image.
     *
     * @param event - The image to offer them for. {@link showImage} passes the image it is about
     *     to show, so the image and its buttons change in the same snapshot update.
     * @returns Whether to show the "Previous" and "Next" buttons.
     */
    private navigationState(
        event: MatrixEvent,
    ): Pick<LightboxNavigationViewSnapshot, "canGoToPrevious" | "canGoToNext"> {
        const index = this.indexOfEvent(event);
        return {
            // An older image is known, or the history not fetched yet may hold one
            canGoToPrevious: index > 0 || (this.timeline !== null && this.canPaginateBackwards),
            // A newer image is known, or the history not fetched yet may hold one
            canGoToNext: index >= 0 && (index < this.images.length - 1 || this.canPaginateForwards),
        };
    }

    /**
     * Resolve the URL to show for the given image, replacing the one of the previous image.
     */
    private async resolveSrc(event: MatrixEvent): Promise<void> {
        this.mediaHelper?.destroy();
        const helper = new MediaEventHelper(event);
        this.mediaHelper = helper;

        let src: string | null = null;
        try {
            const content = event.getContent<ImageContent>();
            // Encrypted images of a type we do not render inline are shown only through their thumbnail, as in
            // the timeline. Never fall back to the source: for security, we do not show it.
            const isUnsafeType = Boolean(content.file) && !isMimeTypeAllowed(content.info?.mimetype ?? "");
            src = isUnsafeType
                ? await helper.thumbnailUrl.value
                : ((await helper.sourceUrl.value) ?? (await helper.thumbnailUrl.value));
        } catch {
            // Handled below like an image without a URL
        }

        // Ignore the result if another image was shown meanwhile, or the lightbox was closed
        if (this.mediaHelper !== helper) return;
        // The initial URL only shows the initial image, so any other image shows an error instead
        const isInitial = getMediaEventKey(event) === getMediaEventKey(this.props.initialEvent);
        this.snapshot.merge({ src: src ?? (isInitial ? this.props.initialSrc : null) });
    }
}
