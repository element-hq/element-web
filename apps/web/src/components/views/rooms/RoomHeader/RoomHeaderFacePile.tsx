/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useContext, useEffect, useMemo } from "react";
import { type RoomMember } from "matrix-js-sdk/src/matrix";
import { FacePileView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import { FacePileViewModel } from "../../../../viewmodels/avatars/FacePileViewModel";
import { useToggled } from "./toggle/useToggled";
import { RightPanelPhases } from "../../../../stores/right-panel/RightPanelStorePhases";
import { SDKContext } from "../../../../contexts/SDKContext";
import MatrixClientContext from "../../../../contexts/MatrixClientContext";
import { _t } from "../../../../languageHandler";
import { formatCount } from "../../../../utils/FormattingUtils";

/**
 * The number of avatars shown in the room header face pile.
 */
const MAX_FACES = 3;

interface Props {
    /**
     * The joined members of the room.
     */
    members: RoomMember[];
    /**
     * The number of members to show, including invited ones.
     */
    memberCount: number;
}

/**
 * The member list button in the room header: a few member avatars and the member count.
 * It is shown as pressed while the member list is open.
 */
export function RoomHeaderFacePile({ members, memberCount }: Props): JSX.Element {
    const sdkContext = useContext(SDKContext);
    const cli = useContext(MatrixClientContext);
    const shownMembers = useMemo(() => members.slice(0, MAX_FACES), [members]);
    const summary = formatCount(memberCount);
    const ariaLabel = _t("common|n_members", { count: memberCount });
    const tooltipLabel = _t("room|header_face_pile_tooltip");

    const vm = useCreateAutoDisposedViewModel(
        () =>
            new FacePileViewModel({
                cli,
                members: shownMembers,
                size: 20,
                summary,
                ariaLabel,
                tooltipLabel,
                onClick: () => sdkContext.rightPanelStore.showOrHidePhase(RightPanelPhases.MemberList),
            }),
    );

    useEffect(() => {
        vm.setMembers(shownMembers);
    }, [vm, shownMembers]);

    useEffect(() => {
        vm.setLabels({ summary, ariaLabel, tooltipLabel });
    }, [vm, summary, ariaLabel, tooltipLabel]);

    const toggled = useToggled(RightPanelPhases.MemberList);
    useEffect(() => {
        vm.setPressed(toggled);
    }, [vm, toggled]);

    return <FacePileView vm={vm} variant="pill" />;
}
