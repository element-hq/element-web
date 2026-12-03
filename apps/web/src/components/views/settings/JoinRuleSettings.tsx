/*
Copyright 2024 New Vector Ltd.
Copyright 2021 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect, useState } from "react";
import { JoinRule, RestrictedAllowType, type Room, EventType, Visibility } from "matrix-js-sdk/src/matrix";
import { type RoomJoinRulesEventContent } from "matrix-js-sdk/src/types";

import StyledRadioGroup, { type IDefinition } from "../elements/StyledRadioGroup";
import { _t } from "../../../languageHandler";
import AccessibleButton from "../elements/AccessibleButton";
import RoomAvatar from "../avatars/RoomAvatar";
import Modal from "../../../Modal";
import ManageRestrictedJoinRuleDialog from "../dialogs/ManageRestrictedJoinRuleDialog";
import RoomUpgradeWarningDialog, { type IFinishedOpts } from "../dialogs/RoomUpgradeWarningDialog";
import { type RoomUpgradeProgress, upgradeRoom } from "../../../utils/RoomUpgrade";
import { arrayHasDiff } from "../../../utils/arrays";
import { useLocalEcho } from "../../../hooks/useLocalEcho";
import dis from "../../../dispatcher/dispatcher";
import { RoomSettingsTab } from "../dialogs/RoomSettingsDialog-tab";
import { Action } from "../../../dispatcher/actions";
import { type ViewRoomPayload } from "../../../dispatcher/payloads/ViewRoomPayload";
import { doesRoomVersionSupport, PreferredRoomVersions } from "../../../utils/PreferredRoomVersions";
import SettingsStore from "../../../settings/SettingsStore";
import { UIFeature } from "../../../settings/UIFeature";
import LabelledCheckbox from "../elements/LabelledCheckbox";
import { SDKContextClass } from "../../../contexts/SDKContextClass.ts";
import { isKnockJoinRule } from "../../../utils/room/isKnockJoinRule";

export interface JoinRuleSettingsProps {
    room: Room;
    promptUpgrade?: boolean;
    closeSettingsFn(this: void): void;
    onError(this: void, error: unknown): void;
    beforeChange?(this: void, joinRule: JoinRule): Promise<boolean>; // if returns false then aborts the change
    disabledOptions?: Set<JoinRule>;
    hiddenOptions?: Set<JoinRule>;
    recommendedOption?: JoinRule;
}

const JoinRuleSettings: React.FC<JoinRuleSettingsProps> = ({
    room,
    promptUpgrade,
    onError,
    beforeChange,
    closeSettingsFn,
    disabledOptions,
    hiddenOptions,
    recommendedOption,
}) => {
    const cli = room.client;

    const askToJoinEnabled = SettingsStore.getValue("feature_ask_to_join");
    const allowPublicRooms = room.isSpaceRoom()
        ? SettingsStore.getValue(UIFeature.AllowCreatingPublicSpaces)
        : SettingsStore.getValue(UIFeature.AllowCreatingPublicRooms);
    const roomSupportsKnock = doesRoomVersionSupport(room.getVersion(), PreferredRoomVersions.KnockRooms);
    const preferredKnockVersion = !roomSupportsKnock && promptUpgrade ? PreferredRoomVersions.KnockRooms : undefined;

    const roomSupportsRestricted = doesRoomVersionSupport(room.getVersion(), PreferredRoomVersions.RestrictedRooms);
    const preferredRestrictionVersion =
        !roomSupportsRestricted && promptUpgrade ? PreferredRoomVersions.RestrictedRooms : undefined;

    const roomSupportsKnockRestricted = doesRoomVersionSupport(
        room.getVersion(),
        PreferredRoomVersions.KnockRestrictedRooms,
    );
    const preferredKnockRestrictedVersion =
        !roomSupportsKnockRestricted && promptUpgrade ? PreferredRoomVersions.KnockRestrictedRooms : undefined;

    const disabled = !room.currentState.mayClientSendStateEvent(EventType.RoomJoinRules, cli);

    const [content, setContent] = useLocalEcho<RoomJoinRulesEventContent | undefined, RoomJoinRulesEventContent>(
        () => room.currentState.getStateEvents(EventType.RoomJoinRules, "")?.getContent(),
        (content) => cli.sendStateEvent(room.roomId, EventType.RoomJoinRules, content, ""),
        onError,
    );

    const { join_rule: joinRule = JoinRule.Invite } = content || {};
    const restrictedAllowRoomIds =
        joinRule === JoinRule.Restricted || joinRule === JoinRule.KnockRestricted
            ? content?.allow?.filter((o) => o.type === RestrictedAllowType.RoomMembership).map((o) => o.room_id)
            : undefined;

    // Only offer knock_restricted for rooms in a space
    const isInSpace = SDKContextClass.instance.spaceStore.getKnownParents(room.roomId).size > 0;
    const activeSpaceRoom = SDKContextClass.instance.spaceStore.activeSpaceRoom;
    const showKnockRestricted =
        joinRule === JoinRule.KnockRestricted ||
        (isInSpace && (roomSupportsKnockRestricted || !!preferredKnockRestrictedVersion));

    const [isPublicKnockRoom, setIsPublicKnockRoom] = useState(false);

    useEffect(() => {
        if (isKnockJoinRule(joinRule)) {
            cli.getRoomDirectoryVisibility(room.roomId)
                .then(({ visibility }) => setIsPublicKnockRoom(visibility === Visibility.Public))
                .catch(onError);
        }
    }, [cli, joinRule, onError, room.roomId]);

    const onIsPublicKnockRoomChange = (checked: boolean): void => {
        cli.setRoomDirectoryVisibility(room.roomId, checked ? Visibility.Public : Visibility.Private)
            .then(() => setIsPublicKnockRoom(checked))
            .catch(onError);
    };

    const editRestrictedRoomIds = async (): Promise<string[] | undefined> => {
        let selected = restrictedAllowRoomIds;
        if (!selected?.length && SDKContextClass.instance.spaceStore.activeSpaceRoom) {
            selected = [SDKContextClass.instance.spaceStore.activeSpaceRoom.roomId];
        }

        const { finished } = Modal.createDialog(
            ManageRestrictedJoinRuleDialog,
            {
                room,
                selected,
            },
            "mx_ManageRestrictedJoinRuleDialog_wrapper",
        );

        const [roomIds] = await finished;
        return roomIds;
    };

    const upgradeRequiredDialog = (targetVersion: string, description?: ReactNode): void => {
        Modal.createDialog(RoomUpgradeWarningDialog, {
            roomId: room.roomId,
            targetVersion,
            description,
            doUpgrade: async (
                opts: IFinishedOpts,
                fn: (progressText: string, progress: number, total: number) => void,
            ): Promise<void> => {
                const progressCallback = (progress: RoomUpgradeProgress): void => {
                    const total = 2 + progress.updateSpacesTotal + progress.inviteUsersTotal;
                    if (!progress.roomUpgraded) {
                        fn(_t("room_settings|security|join_rule_upgrade_upgrading_room"), 0, total);
                    } else if (!progress.roomSynced) {
                        fn(_t("room_settings|security|join_rule_upgrade_awaiting_room"), 1, total);
                    } else if (
                        progress.inviteUsersProgress !== undefined &&
                        progress.inviteUsersProgress < progress.inviteUsersTotal
                    ) {
                        fn(
                            _t("room_settings|security|join_rule_upgrade_sending_invites", {
                                progress: progress.inviteUsersProgress,
                                count: progress.inviteUsersTotal,
                            }),
                            2 + progress.inviteUsersProgress,
                            total,
                        );
                    } else if (
                        progress.updateSpacesProgress !== undefined &&
                        progress.updateSpacesProgress < progress.updateSpacesTotal
                    ) {
                        fn(
                            _t("room_settings|security|join_rule_upgrade_updating_spaces", {
                                progress: progress.updateSpacesProgress,
                                count: progress.updateSpacesTotal,
                            }),
                            2 + (progress.inviteUsersProgress ?? 0) + progress.updateSpacesProgress,
                            total,
                        );
                    }
                };
                const roomId = await upgradeRoom(
                    room,
                    targetVersion,
                    opts.invite,
                    true,
                    true,
                    true,
                    progressCallback,

                    // We want to keep the RoomUpgradeDialog open during the upgrade, so don't replace it with the
                    // invite progress dialog.
                    /* inhibitInviteProgressDialog: */ true,
                );

                closeSettingsFn?.();

                // switch to the new room in the background
                dis.dispatch<ViewRoomPayload>({
                    action: Action.ViewRoom,
                    room_id: roomId,
                    metricsTrigger: undefined, // other
                });

                // open new settings on this tab
                dis.dispatch({
                    action: "open_room_settings",
                    initial_tab_id: RoomSettingsTab.Security,
                });
            },
        });
    };

    const upgradeRequiredPill = (
        <span className="mx_JoinRuleSettings_upgradeRequired">
            {_t("room_settings|security|join_rule_upgrade_required")}
        </span>
    );
    const withRecommendLabel = (label: string, rule: JoinRule): React.ReactNode =>
        rule === recommendedOption ? (
            <>
                {label} (<span className="mx_JoinRuleSettings_recommended">{_t("common|recommended")}</span>)
            </>
        ) : (
            label
        );

    /**
     * Render the list of spaces whose members can join without asking, with a link to edit it.
     */
    const renderAllowedSpaces = (allowRoomIds: string[], onEditClick: () => void): JSX.Element => {
        // only show the first 4 spaces we know about, so that the UI doesn't grow out of proportion there are lots.
        const shownSpaces = allowRoomIds
            .map((roomId) => cli.getRoom(roomId))
            .filter((room) => room?.isSpaceRoom())
            .slice(0, 4) as Room[];

        let moreText;
        if (shownSpaces.length < allowRoomIds.length) {
            if (shownSpaces.length > 0) {
                moreText = _t("room_settings|security|join_rule_restricted_n_more", {
                    count: allowRoomIds.length - shownSpaces.length,
                });
            } else {
                moreText = _t("room_settings|security|join_rule_restricted_summary", {
                    count: allowRoomIds.length,
                });
            }
        }

        return (
            <div>
                <span>
                    {_t(
                        "room_settings|security|join_rule_restricted_description",
                        {},
                        {
                            a: (sub) => (
                                <AccessibleButton disabled={disabled} onClick={onEditClick} kind="link_inline">
                                    {sub}
                                </AccessibleButton>
                            ),
                        },
                    )}
                </span>

                <div className="mx_JoinRuleSettings_spacesWithAccess">
                    <h4>{_t("room_settings|security|join_rule_restricted_description_spaces")}</h4>
                    {shownSpaces.map((room) => {
                        return (
                            <span key={room.roomId}>
                                <RoomAvatar room={room} size="32px" />
                                {room.name}
                            </span>
                        );
                    })}
                    {moreText && <span>{moreText}</span>}
                </div>
            </div>
        );
    };

    const toAllowRules = (roomIds: string[]): RoomJoinRulesEventContent["allow"] =>
        roomIds.map((roomId) => ({ type: RestrictedAllowType.RoomMembership, room_id: roomId }));

    // Editing the knock_restricted spaces: an empty selection falls back to plain knock.
    const onEditKnockRestrictedClick = async (): Promise<void> => {
        const roomIds = await editRestrictedRoomIds();
        if (!Array.isArray(roomIds)) return;
        setContent(
            roomIds.length
                ? { join_rule: JoinRule.KnockRestricted, allow: toAllowRules(roomIds) }
                : { join_rule: JoinRule.Knock },
        );
    };

    const onKnockRestrictedChange = (checked: boolean): void => {
        if (!checked) {
            setContent({ join_rule: JoinRule.Knock });
        } else if (preferredKnockRestrictedVersion) {
            upgradeRequiredDialog(preferredKnockRestrictedVersion);
        } else {
            void onEditKnockRestrictedClick();
        }
    };

    const definitions: IDefinition<JoinRule>[] = [
        {
            value: JoinRule.Invite,
            label: withRecommendLabel(_t("room_settings|security|join_rule_invite"), JoinRule.Invite),
            description: _t("room_settings|security|join_rule_invite_description"),
            checked:
                joinRule === JoinRule.Invite || (joinRule === JoinRule.Restricted && !restrictedAllowRoomIds?.length),
        },
        {
            value: JoinRule.Public,
            label: withRecommendLabel(_t("room_settings|security|join_rule_public"), JoinRule.Public),
            description: <>{_t("room_settings|security|join_rule_public_description")}</>,
            disabled: disabled || !allowPublicRooms,
        },
    ];

    if (roomSupportsRestricted || preferredRestrictionVersion || joinRule === JoinRule.Restricted) {
        let description;
        if (joinRule === JoinRule.Restricted && restrictedAllowRoomIds?.length) {
            const onRestrictedRoomIdsChange = (newAllowRoomIds: string[]): void => {
                if (!arrayHasDiff(restrictedAllowRoomIds || [], newAllowRoomIds)) return;

                if (!newAllowRoomIds.length) {
                    setContent({
                        join_rule: JoinRule.Invite,
                    });
                    return;
                }

                setContent({
                    join_rule: JoinRule.Restricted,
                    allow: newAllowRoomIds.map((roomId) => ({
                        type: RestrictedAllowType.RoomMembership,
                        room_id: roomId,
                    })),
                });
            };

            const onEditRestrictedClick = async (): Promise<void> => {
                const restrictedAllowRoomIds = await editRestrictedRoomIds();
                if (!Array.isArray(restrictedAllowRoomIds)) return;
                if (restrictedAllowRoomIds.length > 0) {
                    onRestrictedRoomIdsChange(restrictedAllowRoomIds);
                } else {
                    void onChange(JoinRule.Invite);
                }
            };

            description = renderAllowedSpaces(restrictedAllowRoomIds, onEditRestrictedClick);
        } else if (SDKContextClass.instance.spaceStore.activeSpaceRoom) {
            description = _t(
                "room_settings|security|join_rule_restricted_description_active_space",
                {},
                {
                    spaceName: () => <strong>{SDKContextClass.instance.spaceStore.activeSpaceRoom!.name}</strong>,
                },
            );
        } else {
            description = _t("room_settings|security|join_rule_restricted_description_prompt");
        }

        definitions.splice(1, 0, {
            value: JoinRule.Restricted,
            label: (
                <>
                    {withRecommendLabel(_t("room_settings|security|join_rule_restricted"), JoinRule.Restricted)}
                    {preferredRestrictionVersion && upgradeRequiredPill}
                </>
            ),
            description,
            // if there are 0 allowed spaces then render it as invite only instead
            checked: joinRule === JoinRule.Restricted && !!restrictedAllowRoomIds?.length,
        });
    }

    if (askToJoinEnabled && (roomSupportsKnock || preferredKnockVersion)) {
        definitions.splice(Math.max(0, definitions.length - 1), 0, {
            value: JoinRule.Knock,
            label: (
                <>
                    {withRecommendLabel(_t("room_settings|security|join_rule_knock"), JoinRule.Knock)}
                    {preferredKnockVersion && upgradeRequiredPill}
                </>
            ),
            description: (
                <>
                    {_t("room_settings|security|join_rule_knock_description")}
                    {showKnockRestricted && (
                        <LabelledCheckbox
                            className="mx_JoinRuleSettings_labelledCheckbox"
                            disabled={!isKnockJoinRule(joinRule)}
                            label={
                                activeSpaceRoom
                                    ? _t("room_settings|security|join_rule_knock_restricted", {
                                          spaceName: activeSpaceRoom.name,
                                      })
                                    : _t("room_settings|security|join_rule_knock_restricted_authorised_spaces")
                            }
                            onChange={onKnockRestrictedChange}
                            value={joinRule === JoinRule.KnockRestricted}
                        />
                    )}
                    <LabelledCheckbox
                        className="mx_JoinRuleSettings_labelledCheckbox"
                        disabled={!isKnockJoinRule(joinRule)}
                        label={
                            room.isSpaceRoom()
                                ? _t("room_settings|security|publish_space")
                                : _t("room_settings|security|publish_room")
                        }
                        onChange={onIsPublicKnockRoomChange}
                        value={isPublicKnockRoom}
                    />
                    {joinRule === JoinRule.KnockRestricted &&
                        !!restrictedAllowRoomIds?.length &&
                        renderAllowedSpaces(restrictedAllowRoomIds, onEditKnockRestrictedClick)}
                </>
            ),
            // knock_restricted is shown as the "Ask to join" option with its checkbox ticked
            checked: isKnockJoinRule(joinRule),
        });
    }

    const onChange = async (joinRule: JoinRule): Promise<void> => {
        const beforeJoinRule = content?.join_rule;

        let restrictedAllowRoomIds: string[] | undefined;
        if (joinRule === JoinRule.Restricted) {
            if (beforeJoinRule === JoinRule.Restricted || roomSupportsRestricted) {
                // Have the user pick which spaces to allow joins from
                restrictedAllowRoomIds = await editRestrictedRoomIds();
                if (!Array.isArray(restrictedAllowRoomIds)) return;
            } else if (preferredRestrictionVersion) {
                // Block this action on a room upgrade otherwise it'd make their room unjoinable
                const targetVersion = preferredRestrictionVersion;

                let warning: JSX.Element | undefined;
                const userId = cli.getUserId()!;
                const unableToUpdateSomeParents = Array.from(
                    SDKContextClass.instance.spaceStore.getKnownParents(room.roomId),
                ).some((roomId) => !cli.getRoom(roomId)?.currentState.maySendStateEvent(EventType.SpaceChild, userId));
                if (unableToUpdateSomeParents) {
                    warning = <strong>{_t("room_settings|security|join_rule_restricted_upgrade_warning")}</strong>;
                }

                upgradeRequiredDialog(
                    targetVersion,
                    <>
                        {_t("room_settings|security|join_rule_restricted_upgrade_description")}
                        {warning}
                    </>,
                );

                return;
            }

            // when setting to 0 allowed rooms/spaces set to invite only instead as per the note
            if (!restrictedAllowRoomIds?.length) {
                joinRule = JoinRule.Invite;
            }
        } else if (joinRule === JoinRule.Knock) {
            if (preferredKnockVersion) {
                upgradeRequiredDialog(preferredKnockVersion);
                return;
            }
        }

        if (beforeJoinRule === joinRule && !restrictedAllowRoomIds) return;
        if (beforeChange && !(await beforeChange(joinRule))) return;

        const newContent: RoomJoinRulesEventContent = {
            join_rule: joinRule,
        };

        // pre-set the accepted spaces with the currently viewed one as per the microcopy
        if (joinRule === JoinRule.Restricted) {
            newContent.allow = restrictedAllowRoomIds?.map((roomId) => ({
                type: RestrictedAllowType.RoomMembership,
                room_id: roomId,
            }));
        }

        setContent(newContent);
    };

    return (
        <StyledRadioGroup
            name="joinRule"
            value={joinRule}
            onChange={onChange}
            definitions={definitions
                .map((d) => (disabledOptions?.has(d.value) ? { ...d, disabled: true } : d))
                .filter((d) => !hiddenOptions?.has(d.value))}
            disabled={disabled}
            className="mx_JoinRuleSettings_radioButton"
        />
    );
};

export default JoinRuleSettings;
