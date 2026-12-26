/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import KeyIcon from "@vector-im/compound-design-tokens/assets/web/icons/key-solid";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { type SecretStorageKeyDescription } from "matrix-js-sdk/src/secret-storage";

import { _t } from "../../../../languageHandler";
import { useMatrixClientContext } from "../../../../contexts/MatrixClientContext";
import { makeInputToKey } from "../../../../SecurityManager";
import Modal from "../../../../Modal";
import ErrorDialog from "../../dialogs/ErrorDialog";
import { EncryptionCard } from "./EncryptionCard";
import { KeyForm } from "./ChangeRecoveryKeyBody";

interface CheckRecoveryKeyProps {
    /**
     * Called once the user has entered their current recovery key.
     */
    onFinish: () => void;
    /**
     * Called when the go back button is clicked.
     */
    onCancelClick: () => void;
    /**
     * Whether the card is shown in a dialog, which adjusts its styling. Passed to {@link EncryptionCard}.
     */
    dialog?: boolean;
}

/**
 * Lets the user check that the recovery key they have saved is their current one.
 * Shown as one of the cards making up the body of the logout dialog.
 */
export function CheckRecoveryKey({ onFinish, onCancelClick, dialog }: Readonly<CheckRecoveryKeyProps>): JSX.Element {
    const matrixClient = useMatrixClientContext();

    return (
        <EncryptionCard
            Icon={KeyIcon}
            title={_t("settings|encryption|recovery|check_title")}
            description={_t("settings|encryption|recovery|check_description")}
            dialog={dialog}
        >
            <KeyForm
                onSubmit={async (recoveryKey) => {
                    try {
                        const isCorrect = await isCurrentRecoveryKey(matrixClient, recoveryKey);
                        if (isCorrect) onFinish();
                        return isCorrect;
                    } catch (e) {
                        // Leave the form usable, since the key may well be right and we just could not check it.
                        // The raw error is English, so log it and show only translated text.
                        logger.error("Failed to check the recovery key:", e);
                        Modal.createDialog(ErrorDialog, {
                            title: _t("settings|encryption|recovery|check_failed_title"),
                        });
                    }
                }}
                onCancelClick={onCancelClick}
                submitButtonLabel={_t("action|continue")}
                cancelButtonLabel={_t("action|go_back")}
                errorLabel={_t("settings|encryption|recovery|check_error")}
            />
        </EncryptionCard>
    );
}

/**
 * Whether the given input unlocks the default secret storage key, either as a recovery key or,
 * for keys set up with a passphrase, as that passphrase.
 * Rejects if there is no key to check against, or if the check itself fails.
 */
async function isCurrentRecoveryKey(client: MatrixClient, input: string): Promise<boolean> {
    return (await validateCurrentRecoveryKey(client, input)) !== null;
}

/**
 * Get information about the recovery key (secret storage key) provided, if it
 * matches the current recovery key.
 *
 * The provided input is what the user typed: this could be a standard recovery
 * key or a "custom recovery key" (passphrase).
 *
 * If there is no recovery key set up, throws an Error.
 *
 * Returns an array: [
 *     string - the ID of the key (will normally be the default key ID),
 *     SecretStorageKeyDescription - the "keyInfo" - iv and mac validating the
 *                                   key,
 *     Uint8Array<ArrayBuffer> - the bytes of the key itself, after decoding,
 * ]
 *
 * or, if the supplied input does not match the recovery key, returns null.
 */
export async function validateCurrentRecoveryKey(
    client: MatrixClient,
    input: string,
): Promise<[string, SecretStorageKeyDescription, Uint8Array<ArrayBuffer>] | null> {
    // Get hold of what we know about the Recovery Key the user has set up
    const keyTuple = await client.secretStorage.getKey();

    // If the user has not set up a Recovery Key, bail out: we are not expecting
    // to be called in this case.
    if (!keyTuple) {
        throw new Error("The recovery key cannot be checked, as there is no default secret storage key");
    }

    const [keyId, keyInfo] = keyTuple;

    // Get hold of a function that can transform what the user typed into a key
    const inputToKey = makeInputToKey(keyInfo);

    // First we try treating the input as a base58 recovery key, not passphrase
    let key = null;
    try {
        key = await inputToKey({ recoveryKey: input });
    } catch {
        // The input was not a valid base58 recovery key. This is not
        // necessarily a fatal problem - if passphrase is allowed, we will try
        // that next.

        if (keyInfo.passphrase) {
            key = await inputToKey({ passphrase: input });

            // (Note: if the above line throws, it probably indicates that the
            // platform does not provide the crypto libraries we need to convert
            // a passphrase into a key. The previous implementation ignored
            // these errors but I (AJB) think that may not have been deliberate
            // - probably better to allow them to leak out so there is at least
            // some trace of this in the logs. Previously we treated this error
            // condition as if the user had typed the wrong passphrase.)
        }
    }

    if (!key) {
        // We didn't managed to convert the user input into a viable key. It
        // wasn't a well-formed Recovery Key, and we are not allowed to use a
        // passphrase.
        //
        // Since it's not well-formed, it's definitely not the correct key.
        return null;
    }

    // (Note: if keyInfo is lacking a MAC, checkKey will return true
    // unconditionally. This matches the current spec but is probably not a good
    // idea.)
    const isCorrectKey = await client.secretStorage.checkKey(key, keyInfo);

    if (isCorrectKey) {
        // The key provided by the user matches what we know about the stored
        // Recovery Key.
        //
        // Return the key and its metadata
        return [keyId, keyInfo, key];
    } else {
        // This key was well-formed (or a passphrase), but it doesn't match the
        // user's recovery key. Return null.
        return null;
    }
}
