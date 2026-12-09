/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, vi, type Mocked } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { Device, RoomMember } from "matrix-js-sdk/src/matrix";
import { render, screen } from "test-utils-rtl";
import React from "react";

import { clientAndSDKContextRenderOptions, createTestClient, TestSDKContext } from "test-utils";
import { MatrixClientPeg } from "../../../../MatrixClientPeg";
import { UserInfoHeaderView, type UserInfoHeaderViewProps } from "./UserInfoHeaderView";

describe("<UserInfoHeaderView />", () => {
    const defaultRoomId = "!fkfk";
    const defaultUserId = "@user:example.com";

    let mockClient: MatrixClient;
    let mockCrypto: Mocked<CryptoApi>;
    let sdkContext: TestSDKContext;
    let device: Device;

    function makeMember(displayName = "User"): RoomMember {
        const member = new RoomMember(defaultRoomId, defaultUserId);
        member.rawDisplayName = displayName;
        return member;
    }

    beforeEach(() => {
        mockCrypto = vi.mocked({
            getUserDeviceInfo: vi.fn(),
            getUserVerificationStatus: vi.fn(),
            userHasCrossSigningKeys: vi.fn().mockResolvedValue(false),
        } as unknown as CryptoApi);

        mockClient = createTestClient();
        mockClient.doesServerSupportExtendedProfiles = () => Promise.resolve(false);
        sdkContext = new TestSDKContext();
        sdkContext._client = mockClient;

        vi.spyOn(mockClient, "getCrypto").mockReturnValue(mockCrypto);
        vi.spyOn(MatrixClientPeg, "get").mockReturnValue(mockClient);
        vi.spyOn(MatrixClientPeg, "safeGet").mockReturnValue(mockClient);

        device = new Device({
            deviceId: "d1",
            userId: defaultUserId,
            displayName: "my device",
            algorithms: [],
            keys: new Map(),
        });
        mockCrypto.getUserDeviceInfo.mockResolvedValue(
            new Map([[defaultUserId, new Map([[device.deviceId, device]])]]),
        );
    });

    function getComponent(props: Partial<UserInfoHeaderViewProps> = {}): React.JSX.Element {
        return (
            <UserInfoHeaderView
                member={makeMember()}
                devices={[device]}
                hideVerificationSection={false}
                compactAvatar={false}
                {...props}
            />
        );
    }

    function renderComponent(props: Partial<UserInfoHeaderViewProps> = {}): ReturnType<typeof render> {
        return render(getComponent(props), clientAndSDKContextRenderOptions(mockClient, sdkContext));
    }

    it("renders the member's details", () => {
        const { container } = renderComponent();

        expect(screen.getByRole("heading", { name: "User" })).toBeInTheDocument();
        expect(screen.getByTestId("userinfo-mxid")).toHaveTextContent(defaultUserId);
        expect(container).toMatchSnapshot();
    });

    it("renders the verification section", () => {
        const { container } = renderComponent();
        expect(container.getElementsByClassName("mx_UserInfo_verification")).toHaveLength(1);
    });

    it("does not render the verification section if hideVerificationSection is true", () => {
        const { container } = renderComponent({ hideVerificationSection: true });
        expect(container.getElementsByClassName("mx_UserInfo_verification")).toHaveLength(0);
    });

    it("shrinks the avatar when compactAvatar changes", () => {
        const { rerender } = renderComponent();
        const avatar = screen.getByRole("button", { name: "Profile picture" });
        expect(avatar.style.getPropertyValue("--cpd-avatar-size")).toBe("120px");

        rerender(getComponent({ compactAvatar: true }));

        expect(avatar.style.getPropertyValue("--cpd-avatar-size")).toBe("72px");
    });

    it("updates when the member changes", () => {
        const { rerender } = renderComponent();

        rerender(getComponent({ member: makeMember("Renamed User") }));

        expect(screen.getByRole("heading", { name: "Renamed User" })).toBeInTheDocument();
    });
});
