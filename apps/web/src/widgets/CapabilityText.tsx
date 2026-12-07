/*
Copyright 2024 New Vector Ltd.
Copyright 2020, 2021 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    type Capability,
    EventDirection,
    EventKind,
    getTimelineRoomIDFromCapability,
    isTimelineCapability,
    isTimelineCapabilityFor,
    MatrixCapabilities,
    Symbols,
    WidgetEventCapability,
    WidgetKind,
} from "matrix-widget-api";
import {
    EventType,
    M_BEACON,
    M_BEACON_INFO,
    M_POLL_END,
    M_POLL_RESPONSE,
    M_POLL_START,
    type MatrixClient,
    MsgType,
    type Room,
} from "matrix-js-sdk/src/matrix";
import React from "react";

import { _t, _td, type TranslatedString } from "../languageHandler";
import { ElementWidgetCapabilities } from "../stores/widgets/ElementWidgetCapabilities";
import TextWithTooltip from "../components/views/elements/TextWithTooltip";

type GENERIC_WIDGET_KIND = "generic";
const GENERIC_WIDGET_KIND: GENERIC_WIDGET_KIND = "generic";

type SendRecvStaticCapText = Partial<
    Record<
        EventType | string,
        Partial<Record<WidgetKind | GENERIC_WIDGET_KIND, Partial<Record<EventDirection, TranslationKey>>>>
    >
>;

export interface TranslatedCapabilityText {
    primary: TranslatedString;
    byline?: TranslatedString;
}

export type CapabilityLimitedMatrixClient = {
    getRoom: (...props: Parameters<MatrixClient["getRoom"]>) => Pick<Room, "getCanonicalAlias" | "name"> | null;
};

// oxlint-disable-next-line typescript/no-extraneous-class
export class CapabilityText {
    private static simpleCaps: Record<Capability, Partial<Record<WidgetKind | GENERIC_WIDGET_KIND, TranslationKey>>> = {
        [MatrixCapabilities.AlwaysOnScreen]: {
            [WidgetKind.Room]: _td("widget|capability|always_on_screen_viewing_another_room"),
            [GENERIC_WIDGET_KIND]: _td("widget|capability|always_on_screen_generic"),
        },
        [MatrixCapabilities.StickerSending]: {
            [WidgetKind.Room]: _td("widget|capability|send_stickers_this_room"),
            [GENERIC_WIDGET_KIND]: _td("widget|capability|send_stickers_active_room"),
        },
        [ElementWidgetCapabilities.CanChangeViewedRoom]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|switch_room"),
        },
        [MatrixCapabilities.MSC2931Navigate]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|switch_room_message_user"),
        },
        [MatrixCapabilities.MSC4039DownloadFile]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|download_file"),
        },
        [MatrixCapabilities.MSC4039UploadFile]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|upload_file"),
        },
        [MatrixCapabilities.Screenshots]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|screenshots"),
        },
        // Same value as MatrixCapabilities.RequiresClient
        [ElementWidgetCapabilities.RequiresClient]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|requires_client"),
        },
        [MatrixCapabilities.MSC3846TurnServers]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|turn_servers"),
        },
        [MatrixCapabilities.MSC3973UserDirectorySearch]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|user_directory_search"),
        },
        [MatrixCapabilities.MSC4157SendDelayedEvent]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|send_delayed_events"),
        },
        [MatrixCapabilities.MSC4157UpdateDelayedEvent]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|update_delayed_events"),
        },
        [MatrixCapabilities.MSC4407SendStickyEvent]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|send_sticky_events"),
        },
        [MatrixCapabilities.MSC4407ReceiveStickyEvent]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|receive_sticky_events"),
        },
        [MatrixCapabilities.MSC4515RtcTransports]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|rtc_transports"),
        },
        [MatrixCapabilities.MSC4533RtcLivekitGetToken]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|rtc_get_token"),
        },
        [MatrixCapabilities.MSC4533RtcLivekitDelegateDelayedLeave]: {
            [GENERIC_WIDGET_KIND]: _td("widget|capability|rtc_delegate_delayed_leave"),
        },
    };

    private static stateSendRecvCaps: SendRecvStaticCapText = {
        [EventType.RoomTopic]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_topic_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_topic_change_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_topic_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_topic_change_active_room"),
            },
        },
        [EventType.RoomName]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_name_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_name_change_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_name_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_name_change_active_room"),
            },
        },
        [EventType.RoomAvatar]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_avatar_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_avatar_change_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_avatar_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_avatar_change_active_room"),
            },
        },
        [EventType.RoomMember]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|remove_ban_invite_leave_this_room"),
                [EventDirection.Receive]: _td("widget|capability|receive_membership_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|remove_ban_invite_leave_active_room"),
                [EventDirection.Receive]: _td("widget|capability|receive_membership_active_room"),
            },
        },
        [EventType.RoomPowerLevels]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_permissions_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_permissions_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_permissions_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_permissions_active_room"),
            },
        },
        [EventType.RoomJoinRules]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_join_rules_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_join_rules_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_join_rules_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_join_rules_active_room"),
            },
        },
        [EventType.RoomCanonicalAlias]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_main_address_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_main_address_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_main_address_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_main_address_active_room"),
            },
        },
        [EventType.RoomHistoryVisibility]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_history_visibility_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_history_visibility_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_history_visibility_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_history_visibility_active_room"),
            },
        },
        [EventType.RoomGuestAccess]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_guest_access_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_guest_access_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_guest_access_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_guest_access_active_room"),
            },
        },
        [EventType.RoomEncryption]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_encryption_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_encryption_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_encryption_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_encryption_active_room"),
            },
        },
        [EventType.RoomPinnedEvents]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_pinned_messages_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_pinned_messages_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_pinned_messages_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_pinned_messages_active_room"),
            },
        },
        [EventType.RoomServerAcl]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_server_acl_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_server_acl_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_server_acl_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_server_acl_active_room"),
            },
        },
        [EventType.RoomTombstone]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|upgrade_room_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_room_upgrade_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|upgrade_room_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_room_upgrade_active_room"),
            },
        },
        [EventType.RoomCreate]: {
            [WidgetKind.Room]: {
                [EventDirection.Receive]: _td("widget|capability|see_room_creation_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Receive]: _td("widget|capability|see_room_creation_active_room"),
            },
        },
        [EventType.RoomThirdPartyInvite]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|invite_by_email_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_email_invites_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|invite_by_email_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_email_invites_active_room"),
            },
        },
        [EventType.SpaceChild]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_space_children_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_space_children_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_space_children_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_space_children_active_room"),
            },
        },
        [EventType.SpaceParent]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_space_parents_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_space_parents_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_space_parents_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_space_parents_active_room"),
            },
        },
        [EventType.PolicyRuleUser]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_policy_rules_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_policy_rules_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_policy_rules_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_policy_rules_active_room"),
            },
        },
        [EventType.PolicyRuleRoom]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_policy_rules_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_policy_rules_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_policy_rules_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_policy_rules_active_room"),
            },
        },
        [EventType.PolicyRuleServer]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|change_policy_rules_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_policy_rules_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|change_policy_rules_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_policy_rules_active_room"),
            },
        },
        [M_BEACON_INFO.name]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|share_live_location_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_live_locations_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|share_live_location_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_live_locations_active_room"),
            },
        },
        [M_BEACON_INFO.altName]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|share_live_location_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_live_locations_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|share_live_location_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_live_locations_active_room"),
            },
        },
        [EventType.GroupCallPrefix]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|start_end_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|start_end_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.RTCSlot]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|start_end_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|start_end_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.GroupCallMemberPrefix]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|join_leave_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_members_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|join_leave_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_members_active_room"),
            },
        },
    };

    private static nonStateSendRecvCaps: SendRecvStaticCapText = {
        [EventType.Sticker]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_stickers_this_room_as_you"),
                [EventDirection.Receive]: _td("widget|capability|see_sticker_posted_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_stickers_active_room_as_you"),
                [EventDirection.Receive]: _td("widget|capability|see_sticker_posted_active_room"),
            },
        },
        [EventType.RoomRedaction]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|remove_messages_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_removed_messages_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|remove_messages_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_removed_messages_active_room"),
            },
        },
        [EventType.Reaction]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_reactions_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_reactions_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_reactions_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_reactions_active_room"),
            },
        },
        [EventType.RoomMessageEncrypted]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_encrypted_events_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_encrypted_events_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_encrypted_events_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_encrypted_events_active_room"),
            },
        },
        [EventType.CallInvite]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.CallCandidates]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.CallAnswer]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.CallHangup]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.CallReject]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.CallSelectAnswer]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.CallNegotiate]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.CallSDPStreamMetadataChanged]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.CallSDPStreamMetadataChangedPrefix]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|make_answer_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_calls_active_room"),
            },
        },
        [EventType.RTCMembership]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|join_leave_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_members_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|join_leave_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_members_active_room"),
            },
        },
        [EventType.RTCMembershipStable]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|join_leave_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_members_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|join_leave_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_members_active_room"),
            },
        },
        [EventType.CallNotify]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_call_notifications_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_notifications_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_call_notifications_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_notifications_active_room"),
            },
        },
        [EventType.RTCNotification]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_call_notifications_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_notifications_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_call_notifications_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_call_notifications_active_room"),
            },
        },
        [EventType.RTCDecline]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|decline_calls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_declined_calls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|decline_calls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_declined_calls_active_room"),
            },
        },
        [M_POLL_START.name]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|start_polls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_polls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|start_polls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_polls_active_room"),
            },
        },
        [M_POLL_START.altName]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|start_polls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_polls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|start_polls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_polls_active_room"),
            },
        },
        [M_POLL_RESPONSE.name]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|vote_in_polls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_poll_votes_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|vote_in_polls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_poll_votes_active_room"),
            },
        },
        [M_POLL_RESPONSE.altName]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|vote_in_polls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_poll_votes_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|vote_in_polls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_poll_votes_active_room"),
            },
        },
        [M_POLL_END.name]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|end_polls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_ended_polls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|end_polls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_ended_polls_active_room"),
            },
        },
        [M_POLL_END.altName]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|end_polls_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_ended_polls_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|end_polls_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_ended_polls_active_room"),
            },
        },
        [M_BEACON.name]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|share_live_location_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_live_locations_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|share_live_location_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_live_locations_active_room"),
            },
        },
        [M_BEACON.altName]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|share_live_location_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_live_locations_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|share_live_location_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_live_locations_active_room"),
            },
        },
    };

    // Keyed by msgtype. Only covers common message types; others get a generic string naming the msgtype.
    private static msgTypeSendRecvCaps: SendRecvStaticCapText = {
        [MsgType.Text]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_text_messages_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_text_messages_sent_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_text_messages_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_text_messages_sent_active_room"),
            },
        },
        [MsgType.Emote]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_emotes_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_sent_emotes_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_emotes_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_sent_emotes_active_room"),
            },
        },
        [MsgType.Image]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_media_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_media_sent_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_media_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_media_sent_active_room"),
            },
        },
        [MsgType.Video]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_media_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_media_sent_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_media_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_media_sent_active_room"),
            },
        },
        [MsgType.Audio]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_media_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_media_sent_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_media_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_media_sent_active_room"),
            },
        },
        [MsgType.File]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_media_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_media_sent_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_media_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_media_sent_active_room"),
            },
        },
        [MsgType.Notice]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_notices_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_notices_sent_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_notices_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_notices_sent_active_room"),
            },
        },
        [MsgType.Location]: {
            [WidgetKind.Room]: {
                [EventDirection.Send]: _td("widget|capability|send_locations_this_room"),
                [EventDirection.Receive]: _td("widget|capability|see_locations_sent_this_room"),
            },
            [GENERIC_WIDGET_KIND]: {
                [EventDirection.Send]: _td("widget|capability|send_locations_active_room"),
                [EventDirection.Receive]: _td("widget|capability|see_locations_sent_active_room"),
            },
        },
    };

    /**
     * Look up static text for a type in one of the send/receive tables, preferring the text for the widget's
     * kind and falling back to the generic text.
     */
    private static staticTextFor(
        table: SendRecvStaticCapText,
        type: string,
        kind: WidgetKind,
        direction: EventDirection,
    ): TranslationKey | undefined {
        const textForKind = table[type];
        return (textForKind?.[kind] || textForKind?.[GENERIC_WIDGET_KIND])?.[direction];
    }

    private static bylineFor(eventCap: WidgetEventCapability): TranslatedString {
        if (eventCap.kind === EventKind.State) {
            return !eventCap.keyStr
                ? _t("widget|capability|byline_empty_state_key")
                : // Show the key as code so it stands apart from the surrounding text.
                  _t("widget|capability|byline_state_key", { stateKey: <code>{eventCap.keyStr}</code> });
        }
        return null; // room messages are handled specially
    }

    public static for(
        capability: Capability,
        kind: WidgetKind,
        client: CapabilityLimitedMatrixClient,
    ): TranslatedCapabilityText {
        // TODO: Support MSC3819 (to-device capabilities)

        // First see if we have a super simple line of text to provide back
        if (CapabilityText.simpleCaps[capability]) {
            const textForKind = CapabilityText.simpleCaps[capability];
            if (textForKind[kind]) return { primary: _t(textForKind[kind]) };
            if (textForKind[GENERIC_WIDGET_KIND]) return { primary: _t(textForKind[GENERIC_WIDGET_KIND]) };

            // ... we'll fall through to the generic capability processing at the end of this
            // function if we fail to generate a string for the capability.
        }

        // Try to handle timeline capabilities. The text here implies that the caller has sorted
        // the timeline caps to the end for UI purposes.
        if (isTimelineCapability(capability)) {
            if (isTimelineCapabilityFor(capability, Symbols.AnyRoom)) {
                return { primary: _t("widget|capability|any_room") };
            } else {
                const roomId = getTimelineRoomIDFromCapability(capability);
                const room = client.getRoom(roomId);
                return {
                    primary: _t(
                        "widget|capability|specific_room",
                        {},
                        {
                            Room: () => {
                                if (room) {
                                    return (
                                        <TextWithTooltip tooltip={room.getCanonicalAlias() ?? roomId}>
                                            <strong>{room.name}</strong>
                                        </TextWithTooltip>
                                    );
                                } else {
                                    return (
                                        <strong>
                                            <code>{roomId}</code>
                                        </strong>
                                    );
                                }
                            },
                        },
                    ),
                };
            }
        }

        // We didn't have a super simple line of text, so try processing the capability as the
        // more complex event send/receive permission type.
        const [eventCap] = WidgetEventCapability.findEventCapabilities([capability]);
        if (eventCap) {
            // Special case room messages so they show up a bit cleaner to the user. Result is
            // effectively "Send images" instead of "Send messages... of type images" if we were
            // to handle the msgtype nuances in this function.
            if (eventCap.kind === EventKind.Event && eventCap.eventType === EventType.RoomMessage) {
                return CapabilityText.forRoomMessageCap(eventCap, kind);
            }

            // See if we have a static line of text to provide for the given event type and
            // direction. The hope is that we do for common event types for friendlier copy.
            const evSendRecv =
                eventCap.kind === EventKind.State
                    ? CapabilityText.stateSendRecvCaps
                    : CapabilityText.nonStateSendRecvCaps;
            const staticText = CapabilityText.staticTextFor(evSendRecv, eventCap.eventType, kind, eventCap.direction);
            if (staticText) {
                // no byline because we would have already represented the event properly
                return { primary: _t(staticText) };
            }

            // We don't have anything simple, so just return a generic string for the event cap
            if (kind === WidgetKind.Room) {
                if (eventCap.direction === EventDirection.Send) {
                    return {
                        primary: _t(
                            "widget|capability|send_event_type_this_room",
                            {
                                eventType: eventCap.eventType,
                            },
                            {
                                b: (sub) => <strong>{sub}</strong>,
                            },
                        ),
                        byline: CapabilityText.bylineFor(eventCap),
                    };
                } else {
                    return {
                        primary: _t(
                            "widget|capability|see_event_type_sent_this_room",
                            {
                                eventType: eventCap.eventType,
                            },
                            {
                                b: (sub) => <strong>{sub}</strong>,
                            },
                        ),
                        byline: CapabilityText.bylineFor(eventCap),
                    };
                }
            } else {
                // assume generic
                if (eventCap.direction === EventDirection.Send) {
                    return {
                        primary: _t(
                            "widget|capability|send_event_type_active_room",
                            {
                                eventType: eventCap.eventType,
                            },
                            {
                                b: (sub) => <strong>{sub}</strong>,
                            },
                        ),
                        byline: CapabilityText.bylineFor(eventCap),
                    };
                } else {
                    return {
                        primary: _t(
                            "widget|capability|see_event_type_sent_active_room",
                            {
                                eventType: eventCap.eventType,
                            },
                            {
                                b: (sub) => <strong>{sub}</strong>,
                            },
                        ),
                        byline: CapabilityText.bylineFor(eventCap),
                    };
                }
            }
        }

        // We don't have enough context to render this capability specially, so we'll present it as-is
        return {
            primary: _t(
                "widget|capability|capability",
                { capability },
                {
                    b: (sub) => <strong>{sub}</strong>,
                },
            ),
        };
    }

    private static forRoomMessageCap(eventCap: WidgetEventCapability, kind: WidgetKind): TranslatedCapabilityText {
        // First handle the case of "all messages", which has no msgtype
        if (!eventCap.keyStr) {
            if (eventCap.direction === EventDirection.Send) {
                return {
                    primary:
                        kind === WidgetKind.Room
                            ? _t("widget|capability|send_messages_this_room")
                            : _t("widget|capability|send_messages_active_room"),
                };
            } else {
                return {
                    primary:
                        kind === WidgetKind.Room
                            ? _t("widget|capability|see_messages_sent_this_room")
                            : _t("widget|capability|see_messages_sent_active_room"),
                };
            }
        }

        // Use friendly text for the message types we know about. Other message types fall back to a generic
        // string naming the msgtype.
        const msgTypeText = CapabilityText.staticTextFor(
            CapabilityText.msgTypeSendRecvCaps,
            eventCap.keyStr,
            kind,
            eventCap.direction,
        );
        if (msgTypeText) return { primary: _t(msgTypeText) };

        let primary: TranslatedString;
        if (eventCap.direction === EventDirection.Send) {
            if (kind === WidgetKind.Room) {
                primary = _t(
                    "widget|capability|send_msgtype_this_room",
                    {
                        msgtype: eventCap.keyStr,
                    },
                    {
                        b: (sub) => <strong>{sub}</strong>,
                    },
                );
            } else {
                primary = _t(
                    "widget|capability|send_msgtype_active_room",
                    {
                        msgtype: eventCap.keyStr,
                    },
                    {
                        b: (sub) => <strong>{sub}</strong>,
                    },
                );
            }
        } else {
            if (kind === WidgetKind.Room) {
                primary = _t(
                    "widget|capability|see_msgtype_sent_this_room",
                    {
                        msgtype: eventCap.keyStr,
                    },
                    {
                        b: (sub) => <strong>{sub}</strong>,
                    },
                );
            } else {
                primary = _t(
                    "widget|capability|see_msgtype_sent_active_room",
                    {
                        msgtype: eventCap.keyStr,
                    },
                    {
                        b: (sub) => <strong>{sub}</strong>,
                    },
                );
            }
        }
        return { primary };
    }
}
