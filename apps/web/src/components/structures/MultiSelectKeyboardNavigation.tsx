/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, {
    type FocusEvent,
    type HTMLAttributes,
    type JSX,
    type KeyboardEvent,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
} from "react";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import whatInput from "what-input";
import { type IState } from "@element-hq/web-shared-components";

import { RovingTabIndexContext, RovingTabIndexProvider } from "../../accessibility/RovingTabIndex";
import { useMultiSelectContext } from "../../contexts/MultiSelectContext";
import { type MultiSelect } from "../../models/MultiSelect";
import { getKeyBindingsManager } from "../../KeyBindingsManager";
import { KeyBindingAction } from "../../accessibility/KeyboardShortcuts";
import { _t } from "../../languageHandler";

/** Props for {@link MultiSelectKeyboardNavigation}. */
interface MultiSelectKeyboardNavigationProps {
    /** The events the timeline shows, to find the event of a focused message. */
    events: MatrixEvent[];
    /**
     * Scrolls the timeline to bring a message into view. Called when a key moves focus to another message, since the
     * timeline has to save the new scroll position itself.
     */
    scrollIntoView: (node: HTMLElement) => void;
    /**
     * Renders the timeline's list of messages with the necessary accessibility attributes.
     */
    children: (extraAttributes: HTMLAttributes<HTMLOListElement> | undefined) => ReactNode;
}

/**
 * Extend the selection up/down the timeline, starting by selecting the focused message if it isn't already.
 * Skips over tiles that cannot be selected until one that can be is found.
 */
function extendSelection(instance: MultiSelect, state: IState, events: MatrixEvent[], upwards: boolean): void {
    // Focus may have moved to an unselected message with the arrow keys alone. Extending from it includes it.
    const focusedEvent = state.activeNode && findEvent(events, state.activeNode);
    if (focusedEvent && instance.isSelectable(focusedEvent) && !instance.select(focusedEvent)) {
        // The selection is full, so it can't be extended either.
        return;
    }

    const step = upwards ? -1 : 1;
    const start = state.activeNode ? state.nodes.indexOf(state.activeNode) : -1;
    for (let i = start + step; i >= 0 && i < state.nodes.length; i += step) {
        const node = state.nodes[i];
        // Skip messages that aren't shown, such as those inside a collapsed summary.
        if (node.offsetParent === null) continue;
        const event = findEvent(events, node);
        if (!event || !instance.isSelectable(event)) continue;

        if (instance.select(event)) {
            // The message's focus handler makes it the roving group's active node.
            node.focus();
        }
        return;
    }
}

/** For a given tile node, find the corresponding matrix event. */
function findEvent(events: MatrixEvent[], node: HTMLElement): MatrixEvent | undefined {
    const eventId = node.dataset.eventId;
    return eventId ? events.find((event) => event.getId() === eventId) : undefined;
}

/** For a given event-id, find the DOM node that is rendered for it. */
function findNode(state: IState, eventId: string | undefined): HTMLElement | undefined {
    return eventId ? state.nodes.find((node) => node.dataset.eventId === eventId) : undefined;
}

/**
 * Find the message to put focus on when a selection ends (either by pressing Esc key or clicking Cancel in the selection bar).
 * Ideally, this is the message from which the selection was started. But if the timeline is sufficiently scrolled, that message
 * might be unmounted. In that case, use the message that last had focus in the selection view.
 */
function findNodeToFocusOnSelectionEnd(state: IState, initialEventId: string | undefined): HTMLElement | undefined {
    return findNode(state, initialEventId) ?? state.activeNode ?? undefined;
}

/**
 * Handle the keys specific to selection. Arrow keys without Shift are left to the roving group.
 * @returns Whether the key was handled.
 */
function handleSelectionKey(ev: KeyboardEvent, instance: MultiSelect, state: IState, events: MatrixEvent[]): boolean {
    const focusedNode = state.nodes.find((node) => node === ev.target);

    // Shift + Arrow keys should extend the selection
    if (ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
        if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
            extendSelection(instance, state, events, ev.key === "ArrowUp");
            return true;
        }
        return false;
    }

    switch (getKeyBindingsManager().getAccessibilityAction(ev)) {
        case KeyBindingAction.Space: {
            // Space on anything else in the list, such as a button that expands a summary, keeps its usual effect.
            if (!focusedNode) return false;
            const event = findEvent(events, focusedNode);
            // A message that can't be selected stays as it is.
            if (event) instance.toggle(event);
            return true;
        }
        case KeyBindingAction.Escape: {
            // Exit selection mode, returning focus to the list's messages.
            const node = findNodeToFocusOnSelectionEnd(state, instance.initialEventId);
            instance.stop();
            node?.focus({ preventScroll: true });
            return true;
        }
        default:
            return false;
    }
}

/**
 * Implements listbox accessibility pattern for the tiles when in selection mode:
 * - the messages are one stop in the Tab order i.e tabbing into the list goes to the message that last had focus, which is
 *   initially the message that the selection started from.
 * - Up and Down arrow keys move the focus from message to message.
 * - Space selects or deselects the focused message.
 * - Shift+Up and Shift+Down moves to the next message that can be selected and selects it.
 * - Escape exits selection mode and returns focus to the message the selection started from, or to the message that
 *   last had focus if that one is gone.
 *
 * The messages join the roving group themselves (see `EventTileView`) while the timeline is selecting. Outside
 * selection mode this does nothing, and the timeline keeps its usual keyboard behaviour.
 */
export function MultiSelectKeyboardNavigation({
    events,
    scrollIntoView,
    children,
}: MultiSelectKeyboardNavigationProps): JSX.Element {
    const instance = useMultiSelectContext()?.instance ?? null;

    const onKeyDown = useCallback(
        (ev: KeyboardEvent, state: IState): void => {
            if (!instance) return;
            if (handleSelectionKey(ev, instance, state, events)) {
                ev.preventDefault();
                // Otherwise Space would move focus to the composer, as typing anywhere does.
                ev.stopPropagation();
            }
        },
        [instance, events],
    );

    return (
        <RovingTabIndexProvider handleUpDown={!!instance} onKeyDown={onKeyDown}>
            {({ onKeyDownHandler }) => (
                <ListWrapper instance={instance} onKeyDown={onKeyDownHandler} scrollIntoView={scrollIntoView}>
                    {children}
                </ListWrapper>
            )}
        </RovingTabIndexProvider>
    );
}

/** Props for {@link ListWrapper}. */
interface SelectingListProps {
    /** The selection, or null if the timeline isn't selecting. */
    instance: MultiSelect | null;
    /** The roving group's keyboard handler. */
    onKeyDown: (ev: KeyboardEvent) => void;
    /** As for {@link MultiSelectKeyboardNavigation}. */
    scrollIntoView: MultiSelectKeyboardNavigationProps["scrollIntoView"];
    /** As for {@link MultiSelectKeyboardNavigation}. */
    children: MultiSelectKeyboardNavigationProps["children"];
}

/**
 * Whether an event on the list came from outside it in the page. React passes events from a portal, such as the
 * jump to date menu, to the list even though the portal isn't inside it.
 */
function isFromOutsideList(ev: KeyboardEvent<HTMLOListElement> | FocusEvent<HTMLOListElement>): boolean {
    return !(ev.target instanceof Node) || !ev.currentTarget.contains(ev.target);
}

/**
 * Gives the list its attributes while selecting, and brings focus that enters the list to the message that last had
 * it.
 */
function ListWrapper({ instance, onKeyDown, scrollIntoView, children }: SelectingListProps): JSX.Element {
    const { state } = useContext(RovingTabIndexContext);
    useFocusInitialEventOnSelectionStart(instance);
    useRestoreFocusOnSelectionEnd(instance);

    // Every time focus changes, RovingTabIndex changes its state and onKeyDown.
    // These change would then lead to the extraAttributes passed to the children changing.
    // This resulted in the MessagePanel component re-computing the tiles (i.e a call to getEventTiles()).
    // We avoid this by storing the RovingTabIndex state nad onKeyDown in a ref which is updated by a
    // useLayoutEffect. This ensures that extraAttributes don't change on every focus change.
    const latest = useRef({ state, onKeyDown });
    useLayoutEffect(() => {
        latest.current = { state, onKeyDown };
    });

    // Wrap the onKeyDown from the context provider so that we can call the scrollIntoView function.
    const onKeyDownAndScroll = useCallback(
        (ev: KeyboardEvent<HTMLOListElement>): void => {
            // A popup opened from the list, such as the "Jump to date" menu, keeps its own keys.
            if (isFromOutsideList(ev)) return;
            const focusedBefore = document.activeElement;
            latest.current.onKeyDown(ev);
            const focused = document.activeElement;
            if (focused !== focusedBefore && focused instanceof HTMLElement && instance?.isActive) {
                scrollIntoView(focused);
            }
        },
        [instance, scrollIntoView],
    );

    const onFocus = useCallback((ev: FocusEvent<HTMLOListElement>): void => {
        // Focus moving within a popup opened from the list stays there.
        if (isFromOutsideList(ev)) return;
        // Only focus moved by the keyboard is redirected: a click focuses what was clicked.
        if (whatInput.ask() !== "keyboard") return;
        // Focus moving within the list stays where it goes, so the other buttons in the list can be reached.
        if (ev.relatedTarget instanceof Node && ev.currentTarget.contains(ev.relatedTarget)) return;
        const target = ev.target as HTMLElement;
        const { state } = latest.current;
        // A message focused directly becomes the Tab stop itself.
        if (state.nodes.includes(target)) return;
        // Tab from outside reached another stop in the list first, such as the button of a summary above the
        // message. The messages are one stop, so focus goes to the message that last had it.
        state.activeNode?.focus();
    }, []);

    const extraAttributes = useMemo<HTMLAttributes<HTMLOListElement> | undefined>(
        () =>
            instance
                ? {
                      "role": "listbox",
                      "aria-multiselectable": true,
                      "aria-label": _t("timeline|multi_select|list_labels|forward"),
                      // Selecting changes every message's state; the list shouldn't announce that.
                      "aria-live": "off",
                      "onKeyDown": onKeyDownAndScroll,
                      onFocus,
                  }
                : undefined,
        [instance, onKeyDownAndScroll, onFocus],
    );

    // Avoid rebuilding the timeline when only the focus changed.
    return useMemo(() => <>{children(extraAttributes)}</>, [children, extraAttributes]);
}

/**
 * When entering selection mode (eg: through the Forward button), put focus on the event tile on which the selection
 * started.
 */
function useFocusInitialEventOnSelectionStart(instance: MultiSelect | null): void {
    const { state } = useContext(RovingTabIndexContext);
    // The last MultiSelect instance we saw. Used to return early in the useEffect below.
    const focusedFor = useRef<MultiSelect | null>(null);

    useEffect(() => {
        // If we've already seen this instance, we've already set the focus. So return early.
        if (!instance || focusedFor.current === instance) return;

        // Has the node registered with the RovingTabIndex yet?
        const node = findNode(state, instance.initialEventId);
        if (!node) return;

        // We found the node, store the instance and set the focus so that this does not run again.
        focusedFor.current = instance;
        node.focus({ preventScroll: true });
    }, [instance, state]);
}

/**
 * When a selection ends and focus was lost with it, such as when the Cancel button that had focus is removed, put focus
 * back on the message the selection started from, or on the message that last had focus if that one is gone.
 *
 * This prevents an issue which requires the following sequence of events to happen:
 * 1. The user exits selection mode by clicking on the Cancel button in the selection bar. Since this stops the selection,
 *    the selection bar (which is where the Cancel button is in) unmounts. The consequence of this is that focus is now on the body.
 * 2. Since the selection stopped, each tile unregisters from RovingTabIndex. When the tile that is the tabstop in the selection
 *    (i.e the tracked active node) unregisters, RovingTabIndex will find a sibling node to make it the next tabstop.
 *    If the focus is on the body, it will also schedule a scroll to the activeNode.
 * 3. The above happens sequentially for each tile in the timeline order (because that's the order in which they registered).
 *
 * If the user has scrolled the timeline up enough such that the last tile in the timeline is no longer in the viewport, the above
 * sequence of events causes the timeline to be scrolled to the bottom when the user clicks on the Cancel button.
 */
function useRestoreFocusOnSelectionEnd(instance: MultiSelect | null): void {
    const { state } = useContext(RovingTabIndexContext);
    // The event the current selection started from, remembered because a stopped selection no longer has it.
    const initialEventId = useRef<string | undefined>(undefined);

    // A layout effect, so this runs before the roving group handles the messages leaving it.
    useLayoutEffect(() => {
        if (instance) {
            if (instance.isActive) initialEventId.current = instance.initialEventId;
            return;
        }

        const eventId = initialEventId.current;
        initialEventId.current = undefined;

        // Focus that is somewhere else, such as on the message Escape returned it to, stays there.
        if (!eventId || (document.activeElement && document.activeElement !== document.body)) return;

        findNodeToFocusOnSelectionEnd(state, eventId)?.focus({ preventScroll: true });
    }, [instance, state]);
}
