/*
Copyright 2024 New Vector Ltd.
Copyright 2021, 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type FC, useContext, useEffect, useMemo } from "react";
import { type Room, type RoomMember } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { sortBy } from "lodash";
import { FacePileView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import { _t } from "../../../languageHandler";
import DMRoomMap from "../../../utils/DMRoomMap";
import { useRoomMembers } from "../../../hooks/useRoomMembers";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import { FacePileViewModel } from "../../../viewmodels/avatars/FacePileViewModel";

const DEFAULT_NUM_FACES = 5;

const isKnownMember = (member: RoomMember): boolean => !!DMRoomMap.shared().getDMRoomsForUserId(member.userId)?.length;

interface IProps {
    room: Room;
    /**
     * Only show members the user has a DM with, and show a summary of how many of them have joined.
     */
    onlyKnownUsers?: boolean;
    /**
     * The maximum number of avatars to show.
     */
    numShown?: number;
    /**
     * Called when the face pile is clicked. When unset, the face pile is not a button.
     */
    onClick?: () => void;
    /**
     * Class names for positioning the face pile within its parent.
     */
    className?: string;
}

const RoomFacePile: FC<IProps> = ({
    room,
    onlyKnownUsers = true,
    numShown = DEFAULT_NUM_FACES,
    onClick,
    className,
}) => {
    const cli = useContext(MatrixClientContext);
    const isJoined = room.getMyMembership() === KnownMembership.Join;
    const roomMembers = useRoomMembers(room);
    const count = roomMembers.length;

    const { members, shownMembers } = useMemo(() => {
        // sort users with an explicit avatar first
        const iteratees = [(member: RoomMember): number => (member.getMxcAvatarUrl() ? 0 : 1)];
        let members = roomMembers;
        if (onlyKnownUsers) {
            members = members.filter(isKnownMember);
        } else {
            // sort known users first
            iteratees.unshift((member) => (isKnownMember(member) ? 0 : 1));
        }

        // exclude ourselves from the shown members list
        const shownMembers = sortBy(
            members.filter((m) => m.userId !== cli.getUserId()),
            iteratees,
        ).slice(0, numShown);
        return { members, shownMembers };
    }, [roomMembers, onlyKnownUsers, numShown, cli]);
    const overflow = members.length > numShown;

    // We reverse the order of the shown faces in CSS to simplify their visual overlap,
    // reverse members in tooltip order to make the order between the two match up.
    const commaSeparatedMembers = shownMembers
        .map((m) => m.name)
        .reverse()
        .join(", ");
    const tooltipLabel = onClick ? _t("room|face_pile_tooltip_label", { count }) : _t("common|n_members", { count });
    const tooltipCaption = isJoined
        ? _t("room|face_pile_tooltip_shortcut_joined", { commaSeparatedMembers })
        : _t("room|face_pile_tooltip_shortcut", { commaSeparatedMembers });
    const summary = onlyKnownUsers ? _t("room|face_pile_summary", { count: members.length }) : undefined;

    const vm = useCreateAutoDisposedViewModel(
        () =>
            new FacePileViewModel({
                cli,
                members: shownMembers,
                overflow,
                size: 28,
                summary,
                tooltipLabel,
                tooltipCaption,
                onClick,
            }),
    );
    useEffect(() => {
        vm.setMembers(shownMembers, overflow);
    }, [vm, shownMembers, overflow]);
    useEffect(() => {
        vm.setLabels({ summary, tooltipLabel, tooltipCaption });
    }, [vm, summary, tooltipLabel, tooltipCaption]);
    useEffect(() => {
        vm.setOnClick(onClick);
    }, [vm, onClick]);

    if (shownMembers.length < 1) return null;
    return <FacePileView vm={vm} classNames={className} />;
};

export default RoomFacePile;
