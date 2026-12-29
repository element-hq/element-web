/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type JSX } from "react";

/**
 * Properties of an item added to the Space panel
 * @alpha
 */
export interface SpacePanelItemProps {
    /**
     * A CSS class name for the item
     */
    className?: string;

    /**
     * An icon to show in the item. If not provided, no icon will be shown.
     */
    icon?: JSX.Element;

    /**
     * The label to show in the item
     */
    label: string;

    /**
     * A tooltip to show when hovering over the item
     */
    tooltip?: string;

    /**
     * Styles to apply to the item
     */
    style?: React.CSSProperties;

    /**
     * Callback when the item is selected
     */
    onSelected: () => void;
}

/**
 * A callback that returns a JSX element representing the buttons.
 *
 * @alpha
 * @param roomId - The ID of the room for which the header is being rendered.
 * @returns A JSX element representing the buttons to be rendered in the room header, or undefined if no buttons should be rendered.
 */
export type RoomHeaderButtonsCallback = (roomId: string) => JSX.Element | undefined;

/**
 * A callback that returns a JSX element representing a banner to show below the room header.
 *
 * @alpha
 * @param roomId - The ID of the room for which the banner is being rendered.
 * @returns A JSX element representing the banner, or undefined if no banner should be rendered.
 */
export type RoomBannerCallback = (roomId: string) => JSX.Element | undefined;

/**
 * A callback that returns a JSX element to show in the "Security & Privacy" tab of the room settings.
 *
 * @alpha
 * @param roomId - The ID of the room whose settings are being rendered.
 * @returns A JSX element to be rendered in the tab, or undefined if nothing should be rendered.
 */
export type RoomSettingsSecurityCallback = (roomId: string) => JSX.Element | undefined;

/**
 * A callback that returns a JSX element to show in the "Security & Privacy" tab of the user settings.
 *
 * @alpha
 * @returns A JSX element to be rendered in the tab, or undefined if nothing should be rendered.
 */
export type AppSettingsSecurityCallback = () => JSX.Element | undefined;

/**
 * API for inserting extra UI into Element Web.
 * @alpha Subject to change.
 */
export interface ExtrasApi {
    /**
     * Inserts an item into the space panel as if it were a space button, below
     * buttons for other spaces.
     * If called again with the same spaceKey, will update the existing item.
     * @param spaceKey - A key to identify this space-like item.
     * @param props - Properties of the item to add.
     */
    setSpacePanelItem(spaceKey: string, props: SpacePanelItemProps): void;

    /**
     * Registers a callback to get the list of visible rooms for a given space.
     *
     * Element Web will call this callback when checking if a room is displayed for the given space. For example in case of message editing or replying.
     * If the space added by the module displays a room view and doesn't provide this callback, Element Web won't be able to determine if a room is visible in that space and will redirect to display the room in its vanilla space/metaspace.
     *
     * @param spaceKey - The space key to get visible rooms for.
     * @param cb - A callback that returns the list of visible room IDs.
     */
    getVisibleRoomBySpaceKey(spaceKey: string, cb: () => string[]): void;

    /**
     * Adds a callback to get extra buttons in the room header (which can vary depending on the room being displayed).
     *
     * @param cb - A callback that returns a JSX element representing the buttons (see {@link RoomHeaderButtonsCallback}).
     */
    addRoomHeaderButtonCallback(cb: RoomHeaderButtonsCallback): void;

    /**
     * Adds an entry to the credits list in the Help & About settings tab. Each entry is
     * rendered inside its own list item, after Element's built-in credits.
     * If called again with the same attributionId, will update the existing entry.
     *
     * @param attributionId - A key to identify this credits entry.
     * @param render - A function returning the content of the entry.
     */
    setCreditsAttribution(attributionId: string, render: () => JSX.Element): void;

    /**
     * Adds a callback to get a banner to show below the room header (which can vary depending on the room being displayed).
     * Banners from multiple callbacks are shown in the order in which the callbacks were added.
     *
     * @param cb - A callback that returns a JSX element representing the banner (see {@link RoomBannerCallback}).
     */
    addRoomBannerCallback(cb: RoomBannerCallback): void;

    /**
     * Adds a callback to get extra content for the "Security & Privacy" tab of the room settings, shown below the
     * encryption settings. The content is rendered inside a form, so it must not contain a form of its own.
     *
     * @param cb - A callback that returns a JSX element (see {@link RoomSettingsSecurityCallback}).
     */
    addRoomSettingsSecurityCallback(cb: RoomSettingsSecurityCallback): void;

    /**
     * Adds a callback to get extra content for the "Security & Privacy" tab of the user settings.
     * Content from all callbacks is shown in a single "Modules" section below the encryption settings, in the order in
     * which the callbacks were added.
     *
     * @param cb - A callback that returns a JSX element (see {@link AppSettingsSecurityCallback}).
     */
    addAppSettingsSecurityCallback(cb: AppSettingsSecurityCallback): void;
}
