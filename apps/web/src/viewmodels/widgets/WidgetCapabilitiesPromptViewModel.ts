/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import {
    BaseViewModel,
    type WidgetCapabilitiesPromptCapability,
    type WidgetCapabilitiesPromptViewSnapshot,
    type WidgetCapabilitiesPromptViewModel as WidgetCapabilitiesPromptViewModelInterface,
} from "@element-hq/web-shared-components";
import { type Capability, isTimelineCapability, type WidgetKind } from "matrix-widget-api";
import { lexicographicCompare } from "matrix-js-sdk/src/utils";

import {
    type CapabilityLimitedMatrixClient,
    CapabilityText,
    type TranslatedCapabilityText,
} from "../../widgets/CapabilityText";

/** The user's answer to the widget capabilities prompt. */
export interface WidgetCapabilitiesPromptResult {
    /** The capabilities the user approved. */
    approved: Capability[];
    /** Whether to remember the choice for this widget. */
    remember: boolean;
}

interface WidgetCapabilitiesPromptViewModelProps {
    /**
     * The capabilities the widget is requesting.
     */
    requestedCapabilities: Set<Capability>;
    /**
     * The kind of widget, which changes how capabilities are described.
     */
    widgetKind: WidgetKind;
    /**
     * Called with the user's answer when they approve or decline.
     */
    onFinished: (result: WidgetCapabilitiesPromptResult) => void;
    /**
     * The client, used to look up rooms named by the capabilities.
     */
    client: CapabilityLimitedMatrixClient;
    /**
     * Replaces the default text introducing the list of capabilities.
     */
    description?: string;
    /**
     * Describes each capability, defaults to {@link CapabilityText.for}.
     */
    getCapabilityText?: (capability: Capability) => TranslatedCapabilityText;
    /**
     * Replaces the default label of the toggle to remember the user's choice.
     */
    rememberLabel?: string;
}

/**
 * Order capabilities with timeline capabilities last, then alphabetically. The text for a timeline capability
 * ("The above, but in …") refers to the capabilities listed before it.
 */
function compareCapabilities(capA: Capability, capB: Capability): number {
    const isTimelineA = isTimelineCapability(capA);
    const isTimelineB = isTimelineCapability(capB);
    if (isTimelineA !== isTimelineB) {
        return isTimelineA ? 1 : -1;
    }
    return lexicographicCompare(capA, capB);
}

/**
 * ViewModel for the prompt asking the user which of a widget's requested capabilities to approve.
 * Every capability starts approved, and the choice is remembered by default.
 */
export class WidgetCapabilitiesPromptViewModel
    extends BaseViewModel<WidgetCapabilitiesPromptViewSnapshot, WidgetCapabilitiesPromptViewModelProps>
    implements WidgetCapabilitiesPromptViewModelInterface
{
    public constructor(props: WidgetCapabilitiesPromptViewModelProps) {
        const capabilities = [...props.requestedCapabilities]
            .sort(compareCapabilities)
            .map((id): WidgetCapabilitiesPromptCapability => {
                const text = props.getCapabilityText?.(id) ?? CapabilityText.for(id, props.widgetKind, props.client);
                return { id, label: text.primary, description: text.byline ?? undefined, approved: true };
            });
        super(props, {
            capabilities,
            rememberSelection: true,
            intro: props.description,
            rememberLabel: props.rememberLabel,
        });
    }

    public toggleCapability = (id: string): void => {
        this.snapshot.merge({
            capabilities: this.snapshot.current.capabilities.map((capability) =>
                capability.id === id ? { ...capability, approved: !capability.approved } : capability,
            ),
        });
    };

    public setRememberSelection = (rememberSelection: boolean): void => {
        this.snapshot.merge({ rememberSelection });
    };

    public approve = (): void => {
        const approved = this.snapshot.current.capabilities.filter((c) => c.approved).map((c) => c.id);
        this.finish(approved);
    };

    public declineAll = (): void => {
        this.finish([]);
    };

    private finish(approved: Capability[]): void {
        this.props.onFinished({ approved, remember: this.snapshot.current.rememberSelection });
    }
}
