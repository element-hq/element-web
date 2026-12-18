/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type ComponentProps, type JSX, useCallback } from "react";
import { Breadcrumb } from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../../../languageHandler";
import { ActivateOfflineDevicePanelBody } from "./ActivateOfflineDevicePanelBody";

type ActivateOfflineDevicePanelProps = ComponentProps<typeof ActivateOfflineDevicePanelBody>;

/**
 * The Encryption Settings panel to set up or change the recovery key.
 *
 * A thin wrapper around {@link ActivateOfflineDevicePanelBody}, just adding breadcrumbs.
 */
export function ActivateOfflineDevicePanel(props: Readonly<ActivateOfflineDevicePanelProps>): JSX.Element {
    const { onCancelClick } = props;
    const onBreadcrumbClick = useCallback(() => {
        logger.debug("ActivateOfflineDevicePanel: user cancelled via the breadcrumbs");
        onCancelClick();
    }, [onCancelClick]);

    return (
        <>
            <Breadcrumb
                backLabel={_t("action|back")}
                onBackClick={onBreadcrumbClick}
                pages={[
                    _t("settings|encryption|title"),
                    _t("settings|encryption|offline_device|activate_offline_device"),
                ]}
                onPageClick={onBreadcrumbClick}
            />
            <ActivateOfflineDevicePanelBody {...props} />
        </>
    );
}
