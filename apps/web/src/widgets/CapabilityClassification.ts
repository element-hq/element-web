/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    type Capability,
    EventDirection,
    EventKind,
    isTimelineCapability,
    isTimelineCapabilityFor,
    MatrixCapabilities,
    Symbols,
    WidgetEventCapability,
} from "matrix-widget-api";
import { CapabilityGroup } from "@element-hq/web-shared-components";
import {
    EventType,
    M_BEACON,
    M_BEACON_INFO,
    M_POLL_END,
    M_POLL_RESPONSE,
    M_POLL_START,
} from "matrix-js-sdk/src/matrix";

import { ElementWidgetCapabilities } from "../stores/widgets/ElementWidgetCapabilities";

/** Defines the "risk" level of a capability. */
export enum CapabilityRisk {
    /** Seeing events, fetching most config. */
    Low = 1,
    /** Acting as the user in a way other people see, or controlling some app functionality. */
    Medium = 2,
    /** Changing room/app configuration */
    High = 3,
}

/** Where a capability belongs when asking the user to approve it, and how risky it is. */
export interface CapabilityClassification {
    group: CapabilityGroup;
    risk: CapabilityRisk;
}

const SIMPLE_CAPABILITIES: Partial<Record<Capability, CapabilityClassification>> = {
    [MatrixCapabilities.AlwaysOnScreen]: { group: CapabilityGroup.General, risk: CapabilityRisk.Medium },
    [MatrixCapabilities.Screenshots]: { group: CapabilityGroup.General, risk: CapabilityRisk.Low },
    // Same value as MatrixCapabilities.RequiresClient
    [ElementWidgetCapabilities.RequiresClient]: { group: CapabilityGroup.General, risk: CapabilityRisk.Low },
    [MatrixCapabilities.MSC4039DownloadFile]: { group: CapabilityGroup.General, risk: CapabilityRisk.Low },
    [MatrixCapabilities.MSC4407ReceiveStickyEvent]: { group: CapabilityGroup.General, risk: CapabilityRisk.Low },
    [MatrixCapabilities.MSC2931Navigate]: { group: CapabilityGroup.General, risk: CapabilityRisk.Medium },
    [ElementWidgetCapabilities.CanChangeViewedRoom]: { group: CapabilityGroup.General, risk: CapabilityRisk.Medium },
    [MatrixCapabilities.MSC4039UploadFile]: { group: CapabilityGroup.General, risk: CapabilityRisk.Medium },
    [MatrixCapabilities.MSC4157SendDelayedEvent]: { group: CapabilityGroup.General, risk: CapabilityRisk.Medium },
    [MatrixCapabilities.MSC4157UpdateDelayedEvent]: { group: CapabilityGroup.General, risk: CapabilityRisk.Medium },
    [MatrixCapabilities.MSC4407SendStickyEvent]: { group: CapabilityGroup.General, risk: CapabilityRisk.Medium },
    [MatrixCapabilities.MSC3973UserDirectorySearch]: { group: CapabilityGroup.People, risk: CapabilityRisk.Medium },
    [MatrixCapabilities.StickerSending]: { group: CapabilityGroup.Messages, risk: CapabilityRisk.Medium },
    [MatrixCapabilities.MSC3846TurnServers]: { group: CapabilityGroup.Calls, risk: CapabilityRisk.Low },
    [MatrixCapabilities.MSC4515RtcTransports]: { group: CapabilityGroup.Calls, risk: CapabilityRisk.Low },
    [MatrixCapabilities.MSC4533RtcLivekitGetToken]: { group: CapabilityGroup.Calls, risk: CapabilityRisk.Low },
    [MatrixCapabilities.MSC4533RtcLivekitDelegateDelayedLeave]: {
        group: CapabilityGroup.Calls,
        risk: CapabilityRisk.Low,
    },
};

/** Room state that controls who can reach the room, how it is secured, or where it sits. */
const ROOM_ACCESS_EVENTS = new Set<string>([
    EventType.RoomPowerLevels,
    EventType.RoomJoinRules,
    EventType.RoomEncryption,
    EventType.RoomServerAcl,
    EventType.RoomTombstone,
    EventType.RoomHistoryVisibility,
    EventType.RoomGuestAccess,
    EventType.RoomCanonicalAlias,
    EventType.SpaceChild,
    EventType.SpaceParent,
    EventType.PolicyRuleUser,
    EventType.PolicyRuleRoom,
    EventType.PolicyRuleServer,
]);

/** Room state that changes how the room looks. */
const ROOM_APPEARANCE_EVENTS = new Set<string>([
    EventType.RoomTopic,
    EventType.RoomName,
    EventType.RoomAvatar,
    EventType.RoomPinnedEvents,
    EventType.RoomCreate,
]);

const PEOPLE_EVENTS = new Set<string>([EventType.RoomMember, EventType.RoomThirdPartyInvite]);

const MESSAGE_EVENTS = new Set<string>([
    EventType.RoomMessage,
    EventType.RoomMessageEncrypted,
    EventType.Sticker,
    EventType.Reaction,
    M_POLL_START.name,
    M_POLL_START.altName,
    M_POLL_RESPONSE.name,
    M_POLL_RESPONSE.altName,
    M_POLL_END.name,
    M_POLL_END.altName,
    M_BEACON.name,
    M_BEACON.altName,
    M_BEACON_INFO.name,
    M_BEACON_INFO.altName,
]);

const CALL_EVENTS = new Set<string>([
    EventType.CallInvite,
    EventType.CallCandidates,
    EventType.CallAnswer,
    EventType.CallHangup,
    EventType.CallReject,
    EventType.CallSelectAnswer,
    EventType.CallNegotiate,
    EventType.CallSDPStreamMetadataChanged,
    EventType.CallSDPStreamMetadataChangedPrefix,
    EventType.CallEncryptionKeysPrefix,
    EventType.GroupCallPrefix,
    EventType.GroupCallMemberPrefix,
    EventType.RTCSlot,
    EventType.RTCMembership,
    EventType.RTCMembershipStable,
    EventType.CallNotify,
    EventType.RTCNotification,
    EventType.RTCDecline,
]);

function classifyEventCapability(eventCap: WidgetEventCapability): CapabilityClassification {
    // Sending acts as the user, so it is always at least as risky as seeing the same events.
    const classify = (
        group: CapabilityGroup,
        sendRisk: CapabilityRisk,
        receiveRisk: CapabilityRisk,
    ): CapabilityClassification => ({
        group,
        risk: eventCap.direction === EventDirection.Send ? sendRisk : receiveRisk,
    });
    const type = eventCap.eventType;

    if (eventCap.kind === EventKind.RoomAccount) {
        return classify(CapabilityGroup.Other, CapabilityRisk.Medium, CapabilityRisk.Low);
    }
    // Calls send their encryption keys as to-device messages, so check call events before other to-device ones.
    if (CALL_EVENTS.has(type)) return classify(CapabilityGroup.Calls, CapabilityRisk.Medium, CapabilityRisk.Low);
    if (eventCap.kind === EventKind.ToDevice) {
        return classify(CapabilityGroup.Other, CapabilityRisk.Medium, CapabilityRisk.Low);
    }
    if (ROOM_ACCESS_EVENTS.has(type)) {
        return classify(CapabilityGroup.RoomSettings, CapabilityRisk.High, CapabilityRisk.Low);
    }
    if (ROOM_APPEARANCE_EVENTS.has(type)) {
        return classify(CapabilityGroup.RoomSettings, CapabilityRisk.Medium, CapabilityRisk.Low);
    }
    if (PEOPLE_EVENTS.has(type)) return classify(CapabilityGroup.People, CapabilityRisk.High, CapabilityRisk.Low);
    if (type === EventType.RoomRedaction) {
        return classify(CapabilityGroup.Messages, CapabilityRisk.High, CapabilityRisk.Low);
    }
    if (MESSAGE_EVENTS.has(type)) return classify(CapabilityGroup.Messages, CapabilityRisk.Medium, CapabilityRisk.Low);
    return classify(CapabilityGroup.Other, CapabilityRisk.Medium, CapabilityRisk.Low);
}

/**
 * Work out which group a widget capability belongs in and roughly how risky it is to approve.
 * Capabilities we don't recognise are treated as moderately risky.
 */
export function classifyCapability(capability: Capability): CapabilityClassification {
    const simple = SIMPLE_CAPABILITIES[capability];
    if (simple) return simple;

    if (isTimelineCapability(capability)) {
        return {
            group: CapabilityGroup.Rooms,
            risk: isTimelineCapabilityFor(capability, Symbols.AnyRoom) ? CapabilityRisk.High : CapabilityRisk.Medium,
        };
    }

    const [eventCap] = WidgetEventCapability.findEventCapabilities([capability]);
    if (eventCap) return classifyEventCapability(eventCap);

    return { group: CapabilityGroup.Other, risk: CapabilityRisk.Medium };
}
