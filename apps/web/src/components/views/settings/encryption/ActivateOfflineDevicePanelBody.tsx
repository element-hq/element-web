/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, useCallback, useContext, useState } from "react";
import KeyIcon from "@vector-im/compound-design-tokens/assets/web/icons/key-solid";
import CheckCircleSolidIcon from "@vector-im/compound-design-tokens/assets/web/icons/check-circle-solid";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../../../languageHandler";
import { EncryptionCard } from "./EncryptionCard";
import MatrixClientContext from "../../../../contexts/MatrixClientContext";
import { KeyForm } from "./ChangeRecoveryKeyBody.tsx";
import { Button } from "@vector-im/compound-web";
import { logErrorAndShowErrorDialog } from "../../../../utils/ErrorUtils.tsx";
import { cacheSecretStorageKey, withSecretStorageKeyCache } from "../../../../SecurityManager.ts";
import { initialiseDehydrationIfEnabled } from "../../../../utils/device/dehydration.ts";
import { validateCurrentRecoveryKey } from "./CheckRecoveryKey.tsx";

/**
 * The possible states of the component:
 *
 * - `enter_recovery_key`: Asking the user to enter recovery key
 * - `finished`:           Offline device has been activated
 */
type State = "enter_recovery_key" | "finished";

interface ActivateOfflineDevicePanelBodyProps {
    /**
     * Called when the use clicks "Done" on the `finished` page.
     */
    onFinish: () => void;

    /**
     * Called when the cancel button is clicked.
     */
    onCancelClick: () => void;
}

/**
 * A component to set up or change the recovery key, without the settings breadcrumbs.
 * {@link ActivateOfflineDevicePanel} wraps it for the Encryption Settings panel.
 */
export function ActivateOfflineDevicePanelBody({
    onFinish,
    onCancelClick,
}: Readonly<ActivateOfflineDevicePanelBodyProps>): JSX.Element | null {
    const matrixClient = useContext(MatrixClientContext);

    const [state, setState] = useState<State>("enter_recovery_key");

    const onCancelClickWrapper = useCallback(() => {
        logger.debug("ActivateOfflineDevicePanel: user cancelled");
        onCancelClick();
    }, [onCancelClick]);

    const onSubmit = useCallback(
        async (recoveryKey: string): Promise<boolean | void> => {
            const crypto = matrixClient.getCrypto();

            if (!crypto) {
                logErrorAndShowErrorDialog("Unable to activate offline device: encryption is not set up.", null);
                onFinish();
                return;
            }

            try {
                const validKey = await validateCurrentRecoveryKey(matrixClient, recoveryKey);
                if (!validKey) {
                    // We should not get here, since the checkKey function we provided to KeyForm should mean we never
                    // submit an incorrect key. Bail out.
                    throw new Error("User submitted an invalid recovery key/passphrase, which should not be possible");
                }

                logger.debug("ActivateOfflineDevicePanelBody: activating offline device");

                await withSecretStorageKeyCache(async () => {
                    const [keyId, keyInfo, key] = validKey;
                    cacheSecretStorageKey(keyId, keyInfo, key);
                    await initialiseDehydrationIfEnabled(matrixClient, { createNewKey: true, rehydrate: false });
                });

                setState("finished");
            } catch (e) {
                logErrorAndShowErrorDialog("Failed to set up secret storage", e);
                onFinish();
                return;
            }
        },
        [matrixClient, onFinish],
    );

    async function checkKey(enteredRecoveryKey: string): Promise<boolean> {
        return (await validateCurrentRecoveryKey(matrixClient, enteredRecoveryKey)) !== null;
    }

    switch (state) {
        case "enter_recovery_key":
            return (
                <EncryptionCard
                    Icon={KeyIcon}
                    title={_t("settings|encryption|offline_device|enter_your_recovery_key")}
                    description={_t(
                        "settings|encryption|offline_device|your_recovery_key_is_needed_to_activate_offline_device",
                    )}
                    className="mx_ActivateOfflineDevicePanel"
                >
                    <KeyForm
                        checkKey={checkKey}
                        onCancelClick={onCancelClickWrapper}
                        onSubmit={onSubmit}
                        submitButtonLabel={_t("settings|encryption|offline_device|activate_offline_device")}
                        errorLabel={_t("settings|encryption|recovery|check_error")}
                    />
                </EncryptionCard>
            );
        case "finished":
            return (
                <EncryptionCard
                    Icon={CheckCircleSolidIcon}
                    success={true}
                    title={_t("settings|encryption|offline_device|your_offline_device_is_activated")}
                    description={_t("settings|encryption|offline_device|you_can_now_receive")}
                    className="mx_ActivateOfflineDevicePanel"
                >
                    <Button kind="primary" onClick={onFinish}>
                        {_t("action|done")}
                    </Button>
                </EncryptionCard>
            );
    }
}
