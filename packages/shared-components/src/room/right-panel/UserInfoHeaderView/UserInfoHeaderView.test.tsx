/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, it, vi, afterEach, expect } from "vitest";

import * as stories from "./UserInfoHeaderView.stories";
import {
    UserInfoHeaderView,
    type UserInfoHeaderPresence,
    type UserInfoHeaderViewActions,
    type UserInfoHeaderViewSnapshot,
} from "./UserInfoHeaderView";
import { MockViewModel } from "../../../core/viewmodel/MockViewModel";

const { Default, NoAvatar, WithStatus, CompactAvatar, WithVerificationSlot } = composeStories(stories);

const MINUTE_MS = 60 * 1000;

const baseSnapshot: UserInfoHeaderViewSnapshot = {
    userId: "@alice:example.org",
    displayName: "Alice",
    compactAvatar: false,
};

class TestViewModel extends MockViewModel<UserInfoHeaderViewSnapshot> implements UserInfoHeaderViewActions {
    public onAvatarClick = vi.fn();
    public copyUserId = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
}

describe("UserInfoHeaderView", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("Storybook snapshots", () => {
        it("renders the default state", () => {
            const { container } = render(<Default />);
            expect(container).toMatchSnapshot();
        });

        it("renders without an avatar image", () => {
            const { container } = render(<NoAvatar />);
            expect(container).toMatchSnapshot();
        });
    });

    describe("Rendering", () => {
        it("renders the display name, user ID and local time", () => {
            render(<Default />);

            expect(screen.getByRole("heading", { name: "Alice" })).toBeInTheDocument();
            expect(screen.getByTestId("userinfo-mxid")).toHaveTextContent("@alice:example.org");
            expect(screen.getByText("09:41 GMT")).toBeInTheDocument();
        });

        it("renders the status", () => {
            render(<WithStatus />);
            expect(screen.getByText("On holiday")).toBeInTheDocument();
        });

        it("renders children below the profile", () => {
            render(<WithVerificationSlot />);
            expect(screen.getByRole("button", { name: "Verify User" })).toBeInTheDocument();
        });

        it("shrinks the avatar when compactAvatar is set", () => {
            render(<CompactAvatar />);
            const avatar = screen.getByRole("button", { name: "Profile picture" });
            expect(avatar.style.getPropertyValue("--cpd-avatar-size")).toBe("72px");
        });

        it("hides presence, local time and status when they are unset", () => {
            render(<UserInfoHeaderView vm={new TestViewModel(baseSnapshot)} />);

            expect(screen.queryByText("Online")).not.toBeInTheDocument();
            expect(screen.queryByText("09:41 GMT")).not.toBeInTheDocument();
            expect(screen.queryByText("On holiday")).not.toBeInTheDocument();
        });

        it.each<[string, UserInfoHeaderPresence]>([
            ["Online", { state: "online" }],
            ["Online", { state: "online", currentlyActive: true, lastActiveAgo: 5 * MINUTE_MS }],
            ["Online for 5m", { state: "online", lastActiveAgo: 5 * MINUTE_MS }],
            ["Idle", { state: "idle" }],
            ["Idle for 2h", { state: "idle", lastActiveAgo: 120 * MINUTE_MS }],
            ["Offline", { state: "offline" }],
            ["Offline for 3d", { state: "offline", lastActiveAgo: 3 * 24 * 60 * MINUTE_MS }],
            ["Unknown", { state: "unknown" }],
            ["Unknown for 5m", { state: "unknown", lastActiveAgo: 5 * MINUTE_MS }],
            ["Busy", { state: "busy", lastActiveAgo: 5 * MINUTE_MS }],
            ["Account provider of the user is unreachable", { state: "unreachable" }],
        ])("shows %s for presence %j", (expected, presence) => {
            render(<UserInfoHeaderView vm={new TestViewModel({ ...baseSnapshot, presence })} />);
            expect(screen.getByText(expected)).toBeInTheDocument();
        });
    });

    describe("User interactions", () => {
        it("calls onAvatarClick when the avatar is clicked", async () => {
            const user = userEvent.setup();
            const vm = new TestViewModel(baseSnapshot);
            render(<UserInfoHeaderView vm={vm} />);

            await user.click(screen.getByRole("button", { name: "Profile picture" }));
            expect(vm.onAvatarClick).toHaveBeenCalledTimes(1);
        });

        it("copies the user ID and confirms it in the tooltip", async () => {
            const user = userEvent.setup();
            const vm = new TestViewModel(baseSnapshot);
            vm.copyUserId.mockResolvedValue(true);
            render(<UserInfoHeaderView vm={vm} />);

            await user.click(screen.getByRole("button", { name: "Copy" }));

            expect(vm.copyUserId).toHaveBeenCalledTimes(1);
            expect(await screen.findByRole("button", { name: "Copied!" })).toBeInTheDocument();
        });

        it("shows an error in the tooltip when copying fails", async () => {
            const user = userEvent.setup();
            const vm = new TestViewModel(baseSnapshot);
            vm.copyUserId.mockResolvedValue(false);
            render(<UserInfoHeaderView vm={vm} />);

            await user.click(screen.getByRole("button", { name: "Copy" }));

            expect(await screen.findByRole("button", { name: "Failed to copy" })).toBeInTheDocument();
        });
    });
});
