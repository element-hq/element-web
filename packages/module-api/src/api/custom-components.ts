/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { JSX, ReactNode } from "react";
import type { MatrixEvent } from "../models/event";
import type { AccountAuthInfo } from "./auth.ts";
import type { ComposerApiTarget } from "./composer.ts";

/**
 * Properties for all message components.
 * @alpha Subject to change.
 */
export type CustomMessageComponentProps = {
    /**
     * The Matrix event for this textual body.
     * @alpha
     */
    mxEvent: MatrixEvent;
    /**
     * Whether the message is being rendered as a preview of the message that is being replied to, rather than as a
     * message in its own right.
     * @alpha
     */
    isReplyTile?: boolean;
};

/**
 * Properties to alter the render function of the original component.
 * @alpha Subject to change.
 */
export type OriginalMessageComponentProps = {
    /**
     * Should previews be shown for this event.
     * This may be overriden by user preferences.
     */
    showUrlPreview?: boolean;
};

/**
 * Controls how a custom message is grouped in the timeline.
 * @alpha Subject to change.
 */
export interface CustomMessageGrouping {
    /**
     * Adjacent events from the same renderer are summarized together when their keys match.
     * When omitted, all adjacent events from that renderer share a key.
     */
    getKey?: (mxEvent: MatrixEvent) => string;
    /**
     * Returns the collapsed summary for the visible events in this group.
     * This function must be synchronous.
     */
    getSummary: (events: readonly MatrixEvent[]) => string;
}

/**
 * Hints to specify to Element when rendering events.
 * @alpha Subject to change.
 */
export type CustomMessageRenderHints = {
    /**
     * Should the event be allowed to be edited in the client. This should
     * be set to false if you override the render function, as the module
     * API has no way to display message editing at the moment.
     * Default is true.
     */
    allowEditingEvent?: boolean;
    /**
     * If an event contains media, this function will be called to check
     * if the media can be prompted to be downloaded as a file.
     * If this function is not supplied, media downloads are allowed.
     */
    allowDownloadingMedia?: (mxEvent: MatrixEvent) => Promise<boolean>;
    /**
     * Should the event be formatted as an informational message.
     * Default is false.
     */
    renderAsInfoMessage?: boolean;
    /**
     * Should the sender's profile be rendered for this event.
     * Default is true.
     */
    renderSenderProfile?: boolean;
    /**
     * Custom summary text for grouped messages. The summary is combined with
     * descriptions of other events in the group.
     */
    renderGroupSummary?: CustomMessageGrouping;
};

/**
 * Function used to render a message component.
 * @alpha Subject to change.
 */
export type CustomMessageRenderFunction = (
    /**
     * Properties for the message to be renderered.
     */
    props: CustomMessageComponentProps,
    /**
     * Render function for the original component. This may be omitted if the message would not normally be rendered.
     */
    originalComponent?: (props?: OriginalMessageComponentProps) => React.JSX.Element,
) => JSX.Element;

/**
 * Properties for all message components.
 * @alpha Subject to change.
 */
export type CustomRoomPreviewBarComponentProps = {
    roomId?: string;
    roomAlias?: string;
};

/**
 * Function used to render a room preview bar component.
 * @alpha Unlikely to change
 */
export type CustomRoomPreviewBarRenderFunction = (
    /**
     * Properties for the room preview bar to be rendered.
     */
    props: CustomRoomPreviewBarComponentProps,
    /**
     * Render function for the original component.
     */
    originalComponent: (props: CustomRoomPreviewBarComponentProps) => JSX.Element,
) => JSX.Element;

/**
 * Authentication server config object.
 * @alpha Subject to change.
 */
export interface CustomLoginComponentPropsServerConfig {
    /**
     * The URL of the homeserver's client-server API
     */
    hsUrl: string;
    /**
     * The name of the homeserver to present to the user
     */
    hsName: string;
}

/**
 * Properties for login component.
 * @alpha Subject to change.
 */
export type CustomLoginComponentProps = {
    /**
     * The details of the currently chosen Matrix homeserver
     */
    serverConfig: CustomLoginComponentPropsServerConfig;
    /**
     * The URL fragment to send the user to after authentication is complete
     */
    fragmentAfterLogin?: string;
    /**
     * Additional components to render as children
     */
    children?: ReactNode;
    /**
     * Function to complete login
     * @param data - the data to authenticate the user with
     */
    onLoggedIn(this: void, data: AccountAuthInfo): void;
    /**
     * Function to change the selected server
     * @param config - new server configuration details
     */
    onServerConfigChange(this: void, config: CustomLoginComponentPropsServerConfig): void;
};

/**
 * Function used to render a component with a superset of the known props.
 * @alpha Unlikely to change
 */
export type ExtendablePropsRenderFunction<BaseProps> = <P extends BaseProps>(
    /**
     * Properties for the component to be rendered.
     */
    props: P,
    /**
     * Render function for the original component.
     */
    originalComponent: (props: P) => JSX.Element,
) => JSX.Element;

/**
 * Function used to render a login component.
 * @alpha Unlikely to change
 */
export type CustomLoginRenderFunction = ExtendablePropsRenderFunction<CustomLoginComponentProps>;

/**
 * Properties for composer preview.
 * @alpha Subject to change.
 */
export type CustomComposerPreviewComponentProps = {
    /**
     * The plain text currently inside the composer.
     */
    text: string;
    /**
     * The ID of the room currently in focus.
     */
    roomId: string;
    /**
     * Details about the target of the composer.
     */
    target?: ComposerApiTarget;
    /**
     * Details about what relation the user may be responding to.
     */
    relation?: {
        inReplyToEventId?: string;
        relType?: string;
    };
};

/**
 * Function used to render a composer preview.
 * @alpha Unlikely to change
 */
export type CustomComposerPreviewRenderFunction = ExtendablePropsRenderFunction<CustomComposerPreviewComponentProps>;

/**
 * Properties for a user name decoration.
 * @alpha Subject to change.
 */
export type CustomUserNameDecorationProps = {
    /**
     * The Matrix ID of the user whose name is displayed.
     */
    userId: string;
};

/**
 * Function used to render a decoration next to a user's name.
 * Return null to render nothing.
 * @alpha Subject to change.
 */
export type CustomUserNameDecorationRenderFunction = (props: CustomUserNameDecorationProps) => JSX.Element | null;

/**
 * Properties for the message composer.
 * @alpha Subject to change.
 */
export type CustomMessageComposerComponentProps = {
    /**
     * The ID of the room the composer sends messages to.
     */
    roomId: string;
};

/**
 * Function used to render the message composer.
 * @alpha Subject to change.
 */
export type CustomMessageComposerRenderFunction = ExtendablePropsRenderFunction<CustomMessageComposerComponentProps>;

/**
 * API for inserting custom components into Element.
 * @alpha Subject to change.
 */
export interface CustomComponentsApi {
    /**
     * Register a renderer for a message type in the timeline.
     *
     * The render function should return a rendered component.
     *
     * Multiple render function may be registered for a single event type, however the first matching
     * result will be used. If no events match or are registered then the originalComponent is rendered.
     *
     * @param eventTypeOrFilter - The event type this renderer is for. Use a function for more complex filtering.
     * @param renderer - The render function.
     * @param hints - Hints that alter the way the tile is handled.
     * @example
     * ```
     *  customComponents.registerMessageRenderer("m.room.message", (props, originalComponent) => {
     *       return <YourCustomComponent mxEvent={props.mxEvent} />;
     *  });
     *  customComponents.registerMessageRenderer(
     *      (mxEvent) => mxEvent.getType().matches(/m\.room\.(topic|name)/) && mxEvent.isState(),
     *      (props, originalComponent) => {
     *          return <YourCustomStateRenderer mxEvent={props.mxEvent} />;
     *      }
     * );
     * ```
     */
    registerMessageRenderer(
        eventTypeOrFilter: string | ((mxEvent: MatrixEvent) => boolean),
        renderer: CustomMessageRenderFunction,
        hints?: CustomMessageRenderHints,
    ): void;

    /**
     * Register a renderer for the room preview bar.
     *
     * The render function should return a rendered component.
     *
     * @param renderer - The render function for the room preview bar.
     * @example
     * ```
     *  customComponents.registerRoomPreviewBar((props, OriginalComponent) => {
     *      if (props.roomId === "!some_special_room_id:server") {
     *          return <YourCustomRoomPreviewBarComponent {...props} />;
     *      }
     *      return <YourCustomComponent mxEvent={props.mxEvent} />;
     *  });
     * ```
     */
    registerRoomPreviewBar(renderer: CustomRoomPreviewBarRenderFunction): void;

    /**
     * Register a renderer for the login component.
     *
     * The render function should return a rendered component.
     *
     * @param renderer - The render function for the login component.
     * @example
     * ```
     *  customComponents.registerLoginComponent((props, OriginalComponent) => {
     *      return <YourCustomComponent onLoggedIn={props.onLoggedIn} />;
     *  });
     * ```
     */
    registerLoginComponent(renderer: CustomLoginRenderFunction): void;

    /**
     * Register a renderer for replacing the preview above the message composer.
     *
     * The render function should return a rendered component.
     *
     * Multiple render function may be registered, however the first matching result will be used.
     * If no events match or are registered then the originalComponent is rendered.
     *
     * @param filterFn - A filter function to determine if this renderer should be used.
     * @param renderer - The render function.
     * @example
     * ```
     *  customComponents.registerComposerPreview(
     *      (composerText) => composerText === "hello!",
     *      (props, originalComponent) => {
     *          return <b>You've said hello!</b>;
     *      }
     * );
     * ```
     */
    registerComposerPreview(
        filterFn: (composerText: string, roomId: string) => boolean,
        renderer: CustomComposerPreviewRenderFunction,
    ): void;

    /**
     * Register a renderer for a decoration shown next to a user's name, in the timeline and in the member list.
     *
     * The render function should return a rendered component, or null to render nothing.
     *
     * @param renderer - The render function for the decoration.
     * @example
     * ```
     *  customComponents.registerUserNameDecoration(({ userId }) => {
     *      return userId.startsWith("@bot-") ? <YourBotBadge /> : null;
     *  });
     * ```
     */
    registerUserNameDecoration(renderer: CustomUserNameDecorationRenderFunction): void;

    /**
     * Register a renderer for the message composer, for example to show extra UI around it.
     * It is used for every composer, including the ones in threads.
     *
     * The render function should return a rendered component, which should include the original composer.
     * If the render function throws, the original composer is rendered instead.
     *
     * Only one renderer can be registered, so two modules that both register one can't be used together. If the error
     * thrown for the second one isn't caught in the module's `load` method, Element will fail to start.
     *
     * @param renderer - The render function for the message composer.
     * @throws If a renderer has already been registered.
     * @example
     * ```
     *  customComponents.registerMessageComposerComponent((props, OriginalComponent) => {
     *      return (
     *          <YourComposerContainer roomId={props.roomId}>
     *              <OriginalComponent {...props} />
     *          </YourComposerContainer>
     *      );
     *  });
     * ```
     */
    registerMessageComposerComponent(renderer: CustomMessageComposerRenderFunction): void;
}
