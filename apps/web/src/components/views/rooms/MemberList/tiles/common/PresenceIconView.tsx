/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import classNames from "classnames";
import OnlineOrUnavailableIcon from "@vector-im/compound-design-tokens/assets/web/icons/presence-solid-8x8";
import OfflineIcon from "@vector-im/compound-design-tokens/assets/web/icons/presence-outline-8x8";
import { Tooltip } from "@vector-im/compound-web";

import { _t } from "../../../../../../languageHandler";

interface Props {
    className?: string;
    presenceState: string;
}

function getIconForPresenceState(state: string): JSX.Element | null {
    switch (state) {
        case "online":
            return <OnlineOrUnavailableIcon height="8px" width="8px" className="mx_PresenceIconView_online" />;
        case "offline":
            return <OfflineIcon height="8px" width="8px" className="mx_PresenceIconView_offline" />;
        case "unavailable":
        case "io.element.unreachable":
            return <OnlineOrUnavailableIcon height="8px" width="8px" className="mx_PresenceIconView_unavailable" />;
        default:
            return null;
    }
}

function getTooltipText(state: string): string | null {
    switch (state) {
        case "online":
            return _t("presence|online");
        case "offline":
            return _t("presence|offline");
        case "unavailable":
        case "io.element.unreachable":
            return _t("presence|away");
        default:
            return null;
    }
}

/**
 * Shows an icon for a user's presence state, with the state named in a tooltip.
 * Renders nothing for a state it does not know, such as an unstable one from a server.
 */
const AvatarPresenceIconView: React.FC<Props> = ({ className, presenceState }) => {
    const icon = getIconForPresenceState(presenceState);
    const label = getTooltipText(presenceState);
    if (!icon || !label) return null;

    const names = classNames("mx_PresenceIconView", className);
    return (
        <Tooltip label={label} placement="bottom" isTriggerInteractive={false}>
            <div className={names}>{icon}</div>
        </Tooltip>
    );
};

export default AvatarPresenceIconView;
