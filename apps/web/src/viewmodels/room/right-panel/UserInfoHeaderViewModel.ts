/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { ClientEvent, type MatrixClient, RoomMember, type User } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { copyPlainTextToClipboard } from "@element-hq/element-web-shared-utils";
import {
    BaseViewModel,
    Disposables,
    type UserInfoHeaderPresence,
    type UserInfoHeaderPresenceState,
    type UserInfoHeaderViewModel as UserInfoHeaderViewModelInterface,
    type UserInfoHeaderViewSnapshot,
} from "@element-hq/web-shared-components";

import Modal from "../../../Modal";
import ImageView from "../../../components/views/elements/ImageView";
import { mediaFromMxc } from "../../../customisations/Media";
import SettingsStore from "../../../settings/SettingsStore";
import { BUSY_PRESENCE_NAME, isPresenceEnabled } from "../../../utils/presence";
import { fetchUserStatus } from "../../../utils/userStatus";
import { fetchUserTimezone, formatTimeInTimezone } from "../../../utils/userTimezone";

/** Size of the avatar thumbnail to request, matching the largest size the avatar is shown at. */
const AVATAR_SIZE = 120;

export interface UserInfoHeaderViewModelProps {
    /**
     * The user to show. A room member when the panel was opened from a room.
     */
    member: User | RoomMember;
    /**
     * The Matrix client.
     */
    matrixClient: MatrixClient;
    /**
     * Whether to show the avatar at a smaller size.
     */
    compactAvatar: boolean;
}

/**
 * View model for the header of the user info right panel.
 */
export class UserInfoHeaderViewModel
    extends BaseViewModel<UserInfoHeaderViewSnapshot, UserInfoHeaderViewModelProps>
    implements UserInfoHeaderViewModelInterface
{
    /** Listeners and timers for the current user, replaced when the user changes. */
    private userDisposables = new Disposables();

    public constructor(props: UserInfoHeaderViewModelProps) {
        super(props, {
            ...UserInfoHeaderViewModel.computeMemberSnapshot(props.member, props.matrixClient),
            compactAvatar: props.compactAvatar,
        });
        this.disposables.track(() => this.userDisposables.dispose());
        this.loadUserProfile();
    }

    /**
     * Updates the member being shown.
     */
    public setMember(member: User | RoomMember): void {
        const previousMember = this.props.member;
        if (member === previousMember) return;

        this.props = { ...this.props, member };
        const memberSnapshot = UserInfoHeaderViewModel.computeMemberSnapshot(member, this.props.matrixClient);

        if (member.userId === previousMember.userId) {
            this.snapshot.merge(memberSnapshot);
        } else {
            // Drop the old user's status and local time until the new user's have loaded.
            this.snapshot.merge({ ...memberSnapshot, status: undefined, timezone: undefined });
            this.loadUserProfile();
        }
    }

    /**
     * Updates whether the avatar is shown at a smaller size.
     */
    public setCompactAvatar(compactAvatar: boolean): void {
        this.props = { ...this.props, compactAvatar };
        this.snapshot.merge({ compactAvatar });
    }

    public onAvatarClick = (): void => {
        const { member, matrixClient } = this.props;
        const avatarMxc = UserInfoHeaderViewModel.getAvatarMxc(member);
        if (!avatarMxc) return;
        const httpUrl = mediaFromMxc(avatarMxc, matrixClient).srcHttp;
        if (!httpUrl) return;

        const name = member instanceof RoomMember ? member.name : member.displayName;
        Modal.createDialog(ImageView, { src: httpUrl, name }, "mx_Dialog_lightbox", undefined, true);
    };

    public copyUserId = (): Promise<boolean> => {
        return copyPlainTextToClipboard(this.props.member.userId);
    };

    /**
     * Loads the parts of the snapshot that come from the user's extended profile.
     */
    private loadUserProfile(): void {
        this.userDisposables.dispose();
        this.userDisposables = new Disposables();
        this.loadStatus(this.userDisposables);
        this.loadTimezone(this.userDisposables);
    }

    /**
     * Fetches the user's status, and fetches it again when their profile changes.
     */
    private loadStatus(disposables: Disposables): void {
        if (!SettingsStore.getValue("feature_user_status")) return;

        const { matrixClient } = this.props;
        const { userId } = this.props.member;
        const refresh = async (): Promise<void> => {
            try {
                const status = await fetchUserStatus(matrixClient, userId);
                if (disposables.isDisposed) return;
                this.snapshot.merge({ status });
            } catch (ex) {
                logger.warn(`Failed to get user status for ${userId}`, ex);
            }
        };

        disposables.trackListener(matrixClient, ClientEvent.UserProfileUpdate, (syncedUserId) => {
            if (syncedUserId === userId) void refresh();
        });
        void refresh();
    }

    /**
     * Fetches the user's timezone and shows their local time, refreshed every minute.
     */
    private loadTimezone(disposables: Disposables): void {
        const { matrixClient } = this.props;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const showLocalTime = (timezone: string): void => {
            clearTimeout(timer);
            const now = new Date();
            const showTwelveHour = SettingsStore.getValue("showTwelveHourTimestamps");
            this.snapshot.merge({
                timezone: { timezone, friendly: formatTimeInTimezone(timezone, showTwelveHour, now) },
            });
            // Refresh at the start of the next minute.
            timer = setTimeout(() => showLocalTime(timezone), (60 - now.getSeconds()) * 1000);
        };

        void fetchUserTimezone(matrixClient, this.props.member.userId).then((timezone) => {
            if (disposables.isDisposed || !timezone) return;

            disposables.track(() => clearTimeout(timer));
            const watcherRef = SettingsStore.watchSetting("showTwelveHourTimestamps", null, () =>
                showLocalTime(timezone),
            );
            disposables.track(() => SettingsStore.unwatchSetting(watcherRef));
            showLocalTime(timezone);
        });
    }

    /**
     * Computes the parts of the snapshot that come straight from the member object.
     */
    private static computeMemberSnapshot(
        member: User | RoomMember,
        matrixClient: MatrixClient,
    ): Pick<UserInfoHeaderViewSnapshot, "userId" | "displayName" | "avatarUrl" | "presence"> {
        const avatarMxc = UserInfoHeaderViewModel.getAvatarMxc(member);
        const avatarUrl = avatarMxc
            ? mediaFromMxc(avatarMxc, matrixClient).getThumbnailOfSourceHttp(AVATAR_SIZE, AVATAR_SIZE, "scale")
            : null;

        return {
            userId: member.userId,
            displayName: member.rawDisplayName ?? member.userId,
            avatarUrl: avatarUrl ?? undefined,
            presence: UserInfoHeaderViewModel.computePresence(member, matrixClient),
        };
    }

    private static getAvatarMxc(member: User | RoomMember): string | undefined {
        return member instanceof RoomMember ? member.getMxcAvatarUrl() : member.avatarUrl;
    }

    /**
     * Presence is only known for room members whose user has been loaded, and is hidden entirely
     * when it is disabled for the homeserver.
     */
    private static computePresence(
        member: User | RoomMember,
        matrixClient: MatrixClient,
    ): UserInfoHeaderPresence | undefined {
        if (!isPresenceEnabled(matrixClient)) return undefined;

        const user = member instanceof RoomMember ? member.user : undefined;
        if (!user) return { state: "unknown" };

        return {
            state: UserInfoHeaderViewModel.toPresenceState(user.presence),
            lastActiveAgo: user.lastActiveAgo,
            currentlyActive: user.currentlyActive,
        };
    }

    private static toPresenceState(presence?: string): UserInfoHeaderPresenceState {
        if (presence && BUSY_PRESENCE_NAME.matches(presence)) return "busy";
        switch (presence) {
            case "online":
                return "online";
            case "unavailable":
                return "idle";
            case "offline":
                return "offline";
            case "io.element.unreachable":
                return "unreachable";
            default:
                return "unknown";
        }
    }
}
