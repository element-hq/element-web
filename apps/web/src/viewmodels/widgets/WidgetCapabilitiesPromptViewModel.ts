/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import {
    BaseViewModel,
    CapabilityGroup,
    type WidgetCapabilitiesPromptCapability,
    type WidgetCapabilitiesPromptGroup,
    type WidgetCapabilitiesPromptViewSnapshot,
    type WidgetCapabilitiesPromptViewModel as WidgetCapabilitiesPromptViewModelInterface,
} from "@element-hq/web-shared-components";
import { type Capability, type WidgetKind } from "matrix-widget-api";
import { lexicographicCompare } from "matrix-js-sdk/src/utils";

import SdkConfig from "../../SdkConfig";
import { type CapabilityLimitedMatrixClient, CapabilityText } from "../../widgets/CapabilityText";
import {
    type CapabilityClassification,
    CapabilityRisk,
    classifyCapability,
} from "../../widgets/CapabilityClassification";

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
}

/** The order used to break ties between equally risky groups. */
const GROUP_ORDER = Object.values(CapabilityGroup);

type ClassifiedCapability = CapabilityClassification & { id: Capability };

/** Order capabilities riskiest first, then by group, then alphabetically. */
function compareCapabilities(a: ClassifiedCapability, b: ClassifiedCapability): number {
    return (
        b.risk - a.risk ||
        GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) ||
        lexicographicCompare(a.id, b.id)
    );
}

/**
 * Group the requested capabilities, riskiest first both within and between groups.
 */
function buildGroups({
    requestedCapabilities,
    widgetKind,
    client,
}: WidgetCapabilitiesPromptViewModelProps): WidgetCapabilitiesPromptGroup[] {
    const classified = [...requestedCapabilities]
        .map((id): ClassifiedCapability => ({ id, ...classifyCapability(id) }))
        .sort(compareCapabilities);

    // The list is sorted riskiest first, so each group is added when its riskiest capability is reached. That
    // orders the groups by their riskiest capability, and keeps each group's own capabilities in order.
    const groups = new Map<CapabilityGroup, WidgetCapabilitiesPromptCapability[]>();
    for (const { id, group, risk } of classified) {
        const text = CapabilityText.for(id, widgetKind, client);
        const capabilities = groups.get(group) ?? [];
        capabilities.push({
            id,
            label: text.primary,
            description: text.byline ?? undefined,
            highRisk: risk === CapabilityRisk.High,
            approved: true,
        });
        groups.set(group, capabilities);
    }

    return [...groups].map(([id, capabilities]) => ({ id, capabilities }));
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
        super(props, { groups: buildGroups(props), rememberSelection: true, brand: SdkConfig.get().brand });
    }

    public toggleCapability = (id: string): void => {
        this.snapshot.merge({
            groups: this.snapshot.current.groups.map((group) => ({
                ...group,
                capabilities: group.capabilities.map((capability) =>
                    capability.id === id ? { ...capability, approved: !capability.approved } : capability,
                ),
            })),
        });
    };

    public setRememberSelection = (rememberSelection: boolean): void => {
        this.snapshot.merge({ rememberSelection });
    };

    public approve = (): void => {
        const approved = this.snapshot.current.groups
            .flatMap((group) => group.capabilities)
            .filter((c) => c.approved)
            .map((c) => c.id);
        this.finish(approved);
    };

    public declineAll = (): void => {
        this.finish([]);
    };

    private finish(approved: Capability[]): void {
        this.props.onFinished({ approved, remember: this.snapshot.current.rememberSelection });
    }
}
