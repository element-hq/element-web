/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { useEffect } from "react";
import {
    UserInfoHeaderView as UserInfoHeaderPresentationView,
    useCreateAutoDisposedViewModel,
} from "@element-hq/web-shared-components";

import { type Member, type IDevice } from "../UserInfo";
import { UserInfoHeaderVerificationView } from "./UserInfoHeaderVerificationView";
import { useMatrixClientContext } from "../../../../contexts/MatrixClientContext";
import { UserInfoHeaderViewModel } from "../../../../viewmodels/room/right-panel/UserInfoHeaderViewModel";

export interface UserInfoHeaderViewProps {
    member: Member;
    devices: IDevice[];
    hideVerificationSection: boolean;
    /**
     * Whether to show the avatar at a smaller size.
     */
    compactAvatar: boolean;
}

export const UserInfoHeaderView: React.FC<UserInfoHeaderViewProps> = ({
    member,
    devices,
    hideVerificationSection,
    compactAvatar,
}) => {
    const matrixClient = useMatrixClientContext();
    const vm = useCreateAutoDisposedViewModel(
        () => new UserInfoHeaderViewModel({ member, matrixClient, compactAvatar }),
    );

    useEffect(() => {
        vm.setMember(member);
    }, [member, vm]);

    useEffect(() => {
        vm.setCompactAvatar(compactAvatar);
    }, [compactAvatar, vm]);

    return (
        <UserInfoHeaderPresentationView vm={vm} className="mx_UserInfo_header">
            {!hideVerificationSection && <UserInfoHeaderVerificationView member={member} devices={devices} />}
        </UserInfoHeaderPresentationView>
    );
};
