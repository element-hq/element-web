/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect, useMemo, useState } from "react";
import { type EventTimelineSet, type MatrixEvent } from "matrix-js-sdk/src/matrix";

import { MultiSelectContext, type MultiSelectContextValue } from "../../contexts/MultiSelectContext";
import { useFeatureEnabled } from "../../hooks/useSettings";
import { MultiSelect, type MultiSelectAction, MultiSelectEvent } from "../../models/MultiSelect";
import { compareByTimelineOrder } from "../../utils/event/compareByTimelineOrder";

/** Props for {@link MultiSelectContextProvider}. */
interface MultiSelectContextProviderProps {
    /**
     * Identifies the timeline shown, such as the room ID or the thread root's event ID. When it changes, the
     * selection stops, because the component now shows a different timeline.
     */
    timelineKey: string;
    /** The timeline set the events are shown from, used to sort the selection. Selection can't start without it. */
    timelineSet: EventTimelineSet | undefined;
    /**
     * Whether the timeline can't select right now, for example while search results are shown in its place. While
     * true, any selection stops and no context is provided, so nothing inside can start one.
     */
    disabled?: boolean;
    /** The timeline and the components that take part in its selection, such as the composer area. */
    children: ReactNode;
}

/**
 * Lets one timeline (`RoomView`'s main timeline, `ThreadView` or `TimelineCard`) select events, through
 * {@link MultiSelectContext}.
 *
 * Starting a selection creates a {@link MultiSelect} for it, which stops a selection in any other timeline. The
 * provider holds the instance until it stops, then drops it. It stops the selection itself when the timeline shown
 * changes, when the timeline can't select, when the `feature_multi_select_forward` Labs flag is turned off, and when
 * it unmounts.
 */
export function MultiSelectContextProvider({
    timelineKey,
    timelineSet,
    disabled = false,
    children,
}: MultiSelectContextProviderProps): JSX.Element {
    const featureEnabled = useFeatureEnabled("feature_multi_select_forward");
    const canSelect = featureEnabled && !disabled;
    const [instance, setInstance] = useState<MultiSelect | null>(null);

    // Drop the instance once its selection stops, however it stopped.
    useEffect(() => {
        if (!instance) return;
        const onStopped = (): void => setInstance(null);
        // It may have stopped between being created and this effect running.
        if (!instance.isActive) {
            onStopped();
            return;
        }
        instance.on(MultiSelectEvent.Stopped, onStopped);
        return () => {
            instance.off(MultiSelectEvent.Stopped, onStopped);
        };
    }, [instance]);

    // The timelines which use this context do not remount when changing rooms, so use timelineKey changes to stop
    // any current selection. This also stops it when the provider unmounts. Drop the instance here as well, rather
    // than relying on the Stopped listener above still being attached when this cleanup runs. This cleanup also runs
    // when a new instance replaces this one, so leave the new one in place.
    useEffect(
        () => () => {
            instance?.stop();
            setInstance((current) => (current === instance ? null : current));
        },
        [instance, timelineKey],
    );

    // Stop any current selection while the timeline can't select, for example while it shows search results.
    useEffect(() => {
        if (!canSelect) instance?.stop();
    }, [instance, canSelect]);

    const value = useMemo((): MultiSelectContextValue | null => {
        if (!canSelect) return null;
        return {
            instance,
            startSelection: (event: MatrixEvent, action: MultiSelectAction): void => {
                if (!timelineSet) return;
                const created = MultiSelect.create();
                created.start({
                    action,
                    compareEvents: compareByTimelineOrder(timelineSet),
                    initialEvent: event,
                });
                setInstance(created);
            },
        };
    }, [canSelect, instance, timelineSet]);

    return <MultiSelectContext.Provider value={value}>{children}</MultiSelectContext.Provider>;
}
