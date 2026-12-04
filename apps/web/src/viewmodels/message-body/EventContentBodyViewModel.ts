/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    type IContent,
    type MatrixClient,
    type MatrixEvent,
    MatrixEventEvent,
    MsgType,
    PushRuleKind,
} from "matrix-js-sdk/src/matrix";
import parse from "html-react-parser";
import { PushProcessor } from "matrix-js-sdk/src/pushprocessor";
import { logger } from "matrix-js-sdk/src/logger";
import {
    BaseViewModel,
    type EventContentBodyViewSnapshot,
    type EventContentBodyViewModel as EventContentBodyViewModelInterface,
} from "@element-hq/web-shared-components";

import { bodyToNode } from "../../HtmlUtils";
import PlatformPeg from "../../PlatformPeg";
import {
    combineRenderers,
    type Replacer,
    type RendererMap,
    keywordPillRenderer,
    mentionPillRenderer,
    ambiguousLinkTooltipRenderer,
    codeBlockRenderer,
    emoticonRenderer,
    spoilerRenderer,
} from "../../renderer";
import { filterBoolean } from "../../utils/arrays";
import SettingsStore from "../../settings/SettingsStore";
import { getKatex, loadKatex } from "../../utils/katex";

/**
 * Options for configuring which renderers to apply.
 */
export interface ReplacerOptions {
    /**
     * Whether to render room/user mentions as pills.
     * @default false
     */
    renderMentionPills?: boolean;
    /**
     * Whether to render push rule keywords as pills.
     * @default false
     */
    renderKeywordPills?: boolean;
    /**
     * Whether to render spoilers as hidden content revealed on click.
     * @default false
     */
    renderSpoilers?: boolean;
    /**
     * Whether to render code blocks as syntax highlighted code with a copy to clipboard button.
     * @default false
     */
    renderCodeBlocks?: boolean;
    /**
     * Whether to render tooltips for ambiguous links, only effective on platforms which specify `needsUrlTooltips` true.
     * @default false
     */
    renderTooltipsForAmbiguousLinks?: boolean;
}

/**
 * Props for the EventContentBody ViewModel.
 */
export interface EventContentBodyViewModelProps extends ReplacerOptions {
    /**
     * The content to render.
     */
    content: IContent;
    /**
     * The Matrix event to render, required for renderMentionPills & renderKeywordPills.
     */
    mxEvent?: MatrixEvent;
    /**
     * Whether to keep rendering the given content when `mxEvent` is replaced by an edit,
     * rather than switching to the edited content.
     * @default false
     */
    ignoreReplacements?: boolean;
    /**
     * Whether to strip reply fallbacks from the content before rendering.
     * @default false
     */
    stripReply?: boolean;
    /**
     * Highlights to emphasise in the content.
     */
    highlights?: string[];
    /**
     * Whether to render links as clickable anchors.
     * @default true
     */
    linkify?: boolean;
    /**
     * Whether to include the `dir="auto"` attribute on the rendered element.
     * Always true for "div" elements.
     * @default true
     */
    includeDir?: boolean;
    /**
     * Whether to render the content in a div or span.
     * @default "span"
     */
    as?: "span" | "div";
    /**
     * Whether big emoji should be enabled.
     * @default false
     */
    enableBigEmoji?: boolean;
    stripHtmlColours?: boolean;
    /**
     * Whether media is visible in the event.
     * @default true
     */
    mediaIsVisible?: boolean;
    /**
     * Whether to show pill avatars.
     * @default true
     */
    shouldShowPillAvatar?: boolean;
    /**
     * Matrix client used to resolve room context for renderers.
     */
    client: MatrixClient | null;
}

/**
 * Returns a RegExp pattern for the keyword in the push rule of the given Matrix event, if any.
 */
const getPushDetailsKeywordPatternRegexp = (mxEvent: MatrixEvent): RegExp | undefined => {
    const pushDetails = mxEvent.getPushDetails();
    if (
        pushDetails.rule?.enabled &&
        pushDetails.rule.kind === PushRuleKind.ContentSpecific &&
        pushDetails.rule.pattern
    ) {
        return PushProcessor.getPushRuleGlobRegex(pushDetails.rule.pattern, true, "gi");
    }
    return undefined;
};

/**
 * Creates a replacer function based on the provided options and context.
 */
const createReplacer = (props: EventContentBodyViewModelProps): Replacer => {
    const { content, mxEvent, shouldShowPillAvatar, client, ...options } = props;
    const room = client?.getRoom(mxEvent?.getRoomId()) ?? undefined;
    const isHtml = content.format === "org.matrix.custom.html";
    const keywordRegexpPattern = mxEvent ? getPushDetailsKeywordPatternRegexp(mxEvent) : undefined;

    const replacers = filterBoolean<RendererMap>([
        options.renderMentionPills ? mentionPillRenderer : undefined,
        options.renderKeywordPills && keywordRegexpPattern ? keywordPillRenderer : undefined,
        options.renderTooltipsForAmbiguousLinks && PlatformPeg.get()?.needsUrlTooltips()
            ? ambiguousLinkTooltipRenderer
            : undefined,
        options.renderSpoilers ? spoilerRenderer : undefined,
        options.renderCodeBlocks ? codeBlockRenderer : undefined,
        // Emoticons are only animated on hover when GIFs don't autoplay.
        SettingsStore.getValue("autoplayGifs") ? undefined : emoticonRenderer,
    ]);

    return combineRenderers(...replacers)({
        isHtml,
        mxEvent,
        room,
        shouldShowPillAvatar,
        keywordRegexpPattern,
    });
};

/**
 * ViewModel for EventContentBody component.
 * Handles all Matrix SDK interactions and content processing.
 */
export class EventContentBodyViewModel
    extends BaseViewModel<EventContentBodyViewSnapshot, EventContentBodyViewModelProps>
    implements EventContentBodyViewModelInterface
{
    private watchedEvent?: MatrixEvent;

    private static readonly computeBodySnapshot = (
        props: EventContentBodyViewModelProps,
    ): Pick<EventContentBodyViewSnapshot, "body" | "formattedBody" | "className"> => {
        const { content, stripReply, highlights, linkify, enableBigEmoji, mediaIsVisible } = props;
        const isEmote = content.msgtype === MsgType.Emote;
        const { strippedBody, formattedBody, emojiBodyElements, className } = bodyToNode(content, highlights, {
            disableBigEmoji: isEmote || !enableBigEmoji,
            stripReplyFallback: stripReply,
            mediaIsVisible,
            linkify,
            stripHtmlColours: props.stripHtmlColours,
        });

        return {
            body: emojiBodyElements || strippedBody,
            formattedBody,
            className,
        };
    };

    private static readonly computeDir = (props: EventContentBodyViewModelProps): "auto" | undefined => {
        const { as = "span", includeDir = true } = props;
        return as === "div" || includeDir ? "auto" : undefined;
    };

    private static readonly parseFormattedBody = (
        formattedBody: string,
        replacer?: Replacer,
    ): ReturnType<typeof parse> => parse(formattedBody, replacer ? { replace: replacer } : undefined);

    private static readonly computeSnapshot = (props: EventContentBodyViewModelProps): EventContentBodyViewSnapshot => {
        const { body, formattedBody, className } = EventContentBodyViewModel.computeBodySnapshot(props);
        const replacer = createReplacer(props);
        const dir = EventContentBodyViewModel.computeDir(props);

        return {
            body,
            formattedBody,
            replacer,
            parseFormattedBody: EventContentBodyViewModel.parseFormattedBody,
            className,
            dir,
        };
    };

    public constructor(props: EventContentBodyViewModelProps) {
        const propsWithSettingDefaults: EventContentBodyViewModelProps = {
            ...props,
            renderMentionPills: props.renderMentionPills ?? false,
            renderKeywordPills: props.renderKeywordPills ?? false,
            renderSpoilers: props.renderSpoilers ?? false,
            renderCodeBlocks: props.renderCodeBlocks ?? false,
            renderTooltipsForAmbiguousLinks: props.renderTooltipsForAmbiguousLinks ?? false,
            enableBigEmoji: props.enableBigEmoji ?? SettingsStore.getValue("TextualBody.enableBigEmoji"),
            stripHtmlColours:
                props.stripHtmlColours ?? SettingsStore.getValue("stripHtmlColours", props.mxEvent?.getRoomId()),
            shouldShowPillAvatar: props.shouldShowPillAvatar ?? SettingsStore.getValue("Pill.shouldShowPillAvatar"),
        };

        super(propsWithSettingDefaults, EventContentBodyViewModel.computeSnapshot(propsWithSettingDefaults));
        this.watchEvent(propsWithSettingDefaults.mxEvent);
        this.loadKatexIfNeeded();
        this.disposables.track(this.unwatchEvent);

        const enableBigEmojiWatcherRef = SettingsStore.watchSetting(
            "TextualBody.enableBigEmoji",
            null,
            (_settingName, _roomId, _level, _newValAtLevel, newVal) => {
                this.setEnableBigEmoji(!!newVal);
            },
        );
        this.disposables.track(() => SettingsStore.unwatchSetting(enableBigEmojiWatcherRef));

        const stripHtmlColoursWatcherRef = SettingsStore.watchSetting(
            "stripHtmlColours",
            null,
            (_settingName, _roomId, _level, _newValAtLevel, _newVal) => {
                this.setStripHtmlColours(
                    SettingsStore.getValue("stripHtmlColours", this.props.mxEvent?.getRoomId()),
                );
            },
        );
        this.disposables.track(() => SettingsStore.unwatchSetting(stripHtmlColoursWatcherRef));

        const shouldShowPillAvatarWatcherRef = SettingsStore.watchSetting(
            "Pill.shouldShowPillAvatar",
            null,
            (_settingName, _roomId, _level, _newValAtLevel, newVal) => {
                this.setShouldShowPillAvatar(!!newVal);
            },
        );
        this.disposables.track(() => SettingsStore.unwatchSetting(shouldShowPillAvatarWatcherRef));
    }

    /**
     * If the body contains maths which could not be rendered because KaTeX has not been loaded yet, load it and then
     * render the body again.
     */
    private loadKatexIfNeeded(): void {
        if (getKatex() || !SettingsStore.getValue("feature_latex_maths")) return;
        const formattedBody = this.props.content.formatted_body;
        if (typeof formattedBody !== "string" || !formattedBody.includes("data-mx-maths")) return;

        loadKatex().then(
            () => {
                if (this.isDisposed) return;
                const { body, formattedBody, className } = EventContentBodyViewModel.computeBodySnapshot(this.props);
                this.snapshot.merge({ body, formattedBody, className });
            },
            (e) => logger.error("Failed to load KaTeX", e),
        );
    }

    private readonly onEventContentChanged = (): void => {
        const mxEvent = this.props.mxEvent;
        if (!mxEvent) return;
        this.setEventContent(mxEvent, mxEvent.getContent());
    };

    private watchEvent(mxEvent?: MatrixEvent): void {
        if (this.watchedEvent === mxEvent) return;
        this.unwatchEvent();
        if (this.props.ignoreReplacements) return;
        this.watchedEvent = mxEvent;
        this.watchedEvent?.on(MatrixEventEvent.Replaced, this.onEventContentChanged);
    }

    private readonly unwatchEvent = (): void => {
        this.watchedEvent?.off(MatrixEventEvent.Replaced, this.onEventContentChanged);
        this.watchedEvent = undefined;
    };

    public setEventContent = (mxEvent: MatrixEvent | undefined, content: IContent): void => {
        this.watchEvent(mxEvent);
        this.props.mxEvent = mxEvent;
        this.props.content = content;
        const { body, formattedBody, className } = EventContentBodyViewModel.computeBodySnapshot(this.props);
        const replacer = createReplacer(this.props);

        this.snapshot.merge({ body, formattedBody, replacer, className });
        this.loadKatexIfNeeded();
    };

    public setStripReply = (stripReply?: boolean): void => {
        this.props.stripReply = stripReply;
        const { body, formattedBody, className } = EventContentBodyViewModel.computeBodySnapshot(this.props);

        this.snapshot.merge({ body, formattedBody, className });
    };

    public setHighlights = (highlights?: string[]): void => {
        this.props.highlights = highlights;
        const { body, formattedBody, className } = EventContentBodyViewModel.computeBodySnapshot(this.props);

        this.snapshot.merge({ body, formattedBody, className });
    };

    public setAs = (as: "span" | "div"): void => {
        this.props.as = as;
        const dir = EventContentBodyViewModel.computeDir(this.props);

        this.snapshot.merge({ dir });
    };

    public setEnableBigEmoji = (enableBigEmoji?: boolean): void => {
        this.props.enableBigEmoji = enableBigEmoji;
        const { body, formattedBody, className } = EventContentBodyViewModel.computeBodySnapshot(this.props);

        this.snapshot.merge({ body, formattedBody, className });
    };

    public setStripHtmlColours = (stripHtmlColours?: boolean): void => {
        this.props.stripHtmlColours = stripHtmlColours;
        const { body, formattedBody, className } = EventContentBodyViewModel.computeBodySnapshot(this.props);

        this.snapshot.merge({ body, formattedBody, className });
    };

    public setShouldShowPillAvatar = (shouldShowPillAvatar?: boolean): void => {
        this.props.shouldShowPillAvatar = shouldShowPillAvatar;
        const replacer = createReplacer(this.props);

        this.snapshot.merge({ replacer });
    };
}
