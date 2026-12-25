/*
Copyright 2022-2025 New Vector Ltd

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

import ElectronStore from "electron-store";
import { app, safeStorage, dialog, type SafeStorage, type Session } from "electron";

import { _t } from "./language-helper.js";
import { getConfig } from "./config.js";
import { deleteSafeStorageKeychainItem, hasSafeStorageKeychainItem } from "./macos-keychain.js";
import type { WidgetMediaDecisions } from "./media-permissions.js";
import { mainProcessLog } from "./main-process-log.js";

/**
 * String union type representing all the safeStorage backends.
 * + The "unknown" backend shouldn't exist in practice once the app is ready
 * + The "plaintext" is the temporarily-unencrypted backend for migration, data is wholly unencrypted - uses PlaintextStorageWriter
 * + The "basic_text" backend is the 'plaintext' backend on Linux, data is encrypted but not using the keychain
 * + The "system" backend is the encrypted backend on Windows & macOS, data is encrypted using system keychain
 * + All other backends are linux-specific and are encrypted using the keychain
 */
type SafeStorageBackend = ReturnType<SafeStorage["getSelectedStorageBackend"]> | "system" | "plaintext";
/**
 * The "unknown" backend is not a valid backend, so we exclude it from the type.
 */
type SaneSafeStorageBackend = Exclude<SafeStorageBackend, "unknown">;

/**
 * Map of safeStorage backends to their command line arguments.
 * kwallet6 cannot be specified via command line
 * https://www.electronjs.org/docs/latest/api/safe-storage#safestoragegetselectedstoragebackend-linux
 */
const safeStorageBackendMap: Omit<Record<SaneSafeStorageBackend, string>, "system" | "plaintext"> = {
    basic_text: "basic",
    gnome_libsecret: "gnome-libsecret",
    kwallet: "kwallet",
    kwallet5: "kwallet5",
    kwallet6: "kwallet6",
};

/**
 * Error thrown when a secret is present in storage but cannot be decrypted with the current
 * safeStorage backend (e.g. the OS keychain is temporarily unavailable or locked, or the app's
 * keychain ACL was invalidated by a re-sign/update).
 *
 * This is deliberately distinct from a secret being absent so that callers can avoid destroying a
 * still-valid-but-temporarily-unreadable secret (which would turn a transient failure into permanent
 * session/encryption-key loss). See element-web#32521 and element-web#32715.
 */
export class SafeStorageDecryptionError extends Error {
    public override name = "SafeStorageDecryptionError";
}

function relaunchApp(): void {
    console.info("Relaunching app...");
    app.relaunch();
    app.exit();
}

/**
 * Clear all data stored by the electron session
 */
export async function clearData(electronSession: Session): Promise<void> {
    // For future reference, this previously relaunched the app after clearing
    // stored data. This was problematic because we display a dialog when the app
    // is logged out remotely and this meant that dialog would never be seen.
    // The conclusion is that relauching is not necessary to clear data, see
    // https://github.com/element-hq/element-web/issues/34838 for the detailed
    // investigation.
    Store.instance?.clear();
    mainProcessLog.clear();
    electronSession.flushStorageData();
    await electronSession.clearStorageData();
}

interface StoreData {
    warnBeforeExit: boolean;
    minimizeToTray: boolean;
    spellCheckerEnabled: boolean;
    autoHideMenuBar: boolean;
    locale?: string | string[];
    disableHardwareAcceleration: boolean;
    enableContentProtection: boolean;
    safeStorage?: Record<string, string>;
    /** the safeStorage backend used for the safeStorage data as written */
    safeStorageBackend?: SafeStorageBackend;
    /** whether to explicitly override the safeStorage backend, used for migration */
    safeStorageBackendOverride?: boolean;
    /** whether to perform a migration of the safeStorage data */
    safeStorageBackendMigrate?: boolean;
    /** whether to open the app at login minimised, only valid when app.openAtLogin is true */
    openAtLoginMinimised: boolean;
    /** the user's saved camera/microphone answers for widgets, by origin, see media-permissions.ts */
    widgetMediaPermissions?: Record<string, WidgetMediaDecisions>;
}

/**
 * Fallback storage writer for secrets, mainly used for automated tests and systems without any safeStorage support.
 */
class StorageWriter {
    public constructor(protected readonly store: ElectronStore<StoreData>) {}

    public getKey(key: string): `safeStorage.${string}` {
        return `safeStorage.${key.replaceAll(".", "-")}`;
    }

    public async set(key: string, secret: string): Promise<void> {
        this.store.set(this.getKey(key), secret);
    }

    public async get(key: string): Promise<string | undefined> {
        return this.store.get(this.getKey(key));
    }

    public has(key: string): boolean {
        return this.store.has(this.getKey(key));
    }

    public delete(key: string): void {
        this.store.delete(this.getKey(key));
    }
}

/**
 * Storage writer for secrets using safeStorage.
 *
 * Uses the asynchronous safeStorage APIs, which do not block the main process on the OS keychain
 * and which support key rotation via the `shouldReEncrypt` flag on decryption.
 */
class SafeStorageWriter extends StorageWriter {
    /**
     * The most recent `set()` call for each key which is still encrypting. Because encryption is
     * asynchronous, a `set()` can finish after a later `set()` or `delete()` of the same key; it
     * checks this map before writing so that it never overwrites the newer call's result.
     */
    private readonly pendingSets = new Map<string, object>();

    public async set(key: string, secret: string): Promise<void> {
        const storeKey = this.getKey(key);
        const token = {};
        this.pendingSets.set(storeKey, token);
        try {
            const ciphertext = await safeStorage.encryptStringAsync(secret);
            // A later set() or delete() of this key has been called while we were encrypting, so
            // our value is already out of date: drop it rather than overwrite the newer one.
            if (this.pendingSets.get(storeKey) !== token) return;
            this.store.set(storeKey, ciphertext.toString("base64"));
        } finally {
            if (this.pendingSets.get(storeKey) === token) this.pendingSets.delete(storeKey);
        }
    }

    public delete(key: string): void {
        // Supersede any set() of this key which is still encrypting, so it can't recreate the secret.
        this.pendingSets.delete(this.getKey(key));
        super.delete(key);
    }

    public async get(key: string): Promise<string | undefined> {
        const storeKey = this.getKey(key);
        const ciphertext = this.store.get<string, string | undefined>(storeKey);
        const decrypted = await this.decrypt(ciphertext);
        if (!decrypted) return undefined;
        if (decrypted.shouldReEncrypt) {
            // safeStorage has rotated its key, or a stronger one is now available, so write the
            // secret back under the new key. Failing to do so is not fatal - we still have the
            // secret - so don't let it break the read.
            try {
                await this.reEncrypt(storeKey, ciphertext, decrypted.result);
            } catch (e) {
                console.error("Failed to re-encrypt secret after key rotation", e);
            }
        }
        return decrypted.result;
    }

    /**
     * As {@link get}, but never writes the secret back, even when safeStorage asks for it to be
     * re-encrypted. The migration paths must be able to read every secret before deciding whether
     * to write anything at all, so they cannot use a read which has a write as a side effect.
     */
    public async getWithoutReEncrypt(key: string): Promise<string | undefined> {
        return (await this.decrypt(this.store.get<string, string | undefined>(this.getKey(key))))?.result;
    }

    /**
     * Write a secret back under safeStorage's current key, unless the stored value has changed since
     * it was read. This does not go through {@link set}, which would supersede any newer `set()` of
     * the key, and it must not recreate a secret which was deleted while it was being read.
     */
    private async reEncrypt(
        storeKey: `safeStorage.${string}`,
        readCiphertext: string | undefined,
        secret: string,
    ): Promise<void> {
        const ciphertext = await safeStorage.encryptStringAsync(secret);
        // A set() or delete() of this key has finished since we read it, so our copy is out of date.
        // A set() which is still encrypting will overwrite our value when it finishes.
        if (this.store.get(storeKey) !== readCiphertext) return;
        this.store.set(storeKey, ciphertext.toString("base64"));
    }

    private async decrypt(ciphertext: string | undefined): Promise<Electron.DecryptStringAsyncReturnValue | undefined> {
        if (!ciphertext) {
            // No secret stored.
            return undefined;
        }
        const ciphertextBuffer = Buffer.from(ciphertext, "base64");

        let asyncError: unknown;
        try {
            return await safeStorage.decryptStringAsync(ciphertextBuffer);
        } catch (e) {
            asyncError = e;
        }

        const legacySecret = this.decryptLegacy(ciphertextBuffer);
        // Move the secret to the asynchronous API's key, as the synchronous API is going away.
        if (legacySecret !== undefined) return { result: legacySecret, shouldReEncrypt: true };

        // The secret exists but cannot be decrypted in this session. Returning undefined here (as
        // we used to) is indistinguishable from "no secret stored", which makes callers create or
        // overwrite a fresh secret and permanently destroy the still-valid ciphertext. Throw a
        // typed error instead so callers can preserve the data and recover on a later launch once
        // the keychain is readable again. See element-web#32521 / #32715.
        console.error("Failed to decrypt secret", asyncError);
        throw new SafeStorageDecryptionError("Failed to decrypt safeStorage secret", { cause: asyncError });
    }

    /**
     * Decrypt a secret with the synchronous safeStorage API, for ciphertext the asynchronous API cannot read.
     *
     * On Linux the asynchronous API can fetch its key from a different keyring entry than the synchronous API
     * did (on KDE, "<app> Keys" rather than "Chromium Keys"), so it cannot decrypt secrets written by versions
     * of the app which used the synchronous API. See element-web#35802.
     *
     * Secrets decrypted this way are re-encrypted with the asynchronous API when read through {@link get}, so
     * they stay readable once the synchronous API is removed. Versions of the app which only use the
     * synchronous API can no longer read them after that.
     *
     * @param ciphertext - The encrypted secret.
     * @returns The secret, or undefined if not on Linux or the synchronous API cannot decrypt it either.
     */
    private decryptLegacy(ciphertext: Buffer): string | undefined {
        // TODO: the synchronous API is removed in Electron 46. Secrets which have not been read (and so
        // re-encrypted) by then become unreadable.
        if (process.platform !== "linux") return undefined;
        try {
            return safeStorage.decryptString(ciphertext);
        } catch (e) {
            console.warn("Failed to decrypt secret with the synchronous safeStorage API", e);
            return undefined;
        }
    }
}

export const enum Mode {
    Encrypted = "encrypted", // default
    AllowPlaintext = "allow-plaintext",
    ForcePlaintext = "force-plaintext",
}

/**
 * JSON-backed store for settings which need to be accessible by the main process.
 * Secrets are stored within the `safeStorage` object, encrypted with safeStorage.
 * Any secrets operations are blocked on Electron app ready emit.
 */
class Store extends ElectronStore<StoreData> {
    private static internalInstance?: Store;

    public static get instance(): Store | undefined {
        return Store.internalInstance;
    }

    /**
     * Prepare the store, does not prepare safeStorage, which needs to be done after the app is ready.
     * Must be executed in the first tick of the event loop so that it can call Electron APIs before ready state.
     */
    public static initialize(mode: Mode | undefined): Store {
        if (Store.internalInstance) {
            throw new Error("Store already initialized");
        }

        const store = new Store(mode ?? Mode.Encrypted);
        Store.internalInstance = store;

        if (
            process.platform === "linux" &&
            (store.get("safeStorageBackendOverride") || store.get("safeStorageBackendMigrate"))
        ) {
            const backend = store.get("safeStorageBackend")!;
            if (backend in safeStorageBackendMap) {
                // If the safeStorage backend which was used to write the data is one we can specify via the commandLine
                // then do so to ensure we use the same backend for reading the data.
                app.commandLine.appendSwitch(
                    "password-store",
                    safeStorageBackendMap[backend as keyof typeof safeStorageBackendMap],
                );
            }
        }

        return store;
    }

    // Provides "raw" access to the underlying secrets storage,
    // should be avoided in favour of the getSecret/setSecret/deleteSecret methods.
    private secrets?: StorageWriter;

    private constructor(private mode: Mode) {
        super({
            name: "electron-config",
            clearInvalidConfig: false,
            schema: {
                warnBeforeExit: {
                    type: "boolean",
                    default: true,
                },
                minimizeToTray: {
                    type: "boolean",
                    default: true,
                },
                spellCheckerEnabled: {
                    type: "boolean",
                    default: true,
                },
                autoHideMenuBar: {
                    type: "boolean",
                    default: true,
                },
                locale: {
                    anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
                },
                disableHardwareAcceleration: {
                    type: "boolean",
                    default: false,
                },
                enableContentProtection: {
                    type: "boolean",
                    default: false,
                },
                safeStorage: {
                    type: "object",
                },
                safeStorageBackend: {
                    type: "string",
                },
                safeStorageBackendOverride: {
                    type: "boolean",
                },
                safeStorageBackendMigrate: {
                    type: "boolean",
                },
                openAtLoginMinimised: {
                    type: "boolean",
                    default: true,
                },
            },
        });
    }

    private safeStorageReadyPromise?: Promise<boolean>;
    public async safeStorageReady(): Promise<void> {
        if (!this.safeStorageReadyPromise) {
            throw new Error("prepareSafeStorage must be called before using storage methods");
        }
        await this.safeStorageReadyPromise;
    }

    /**
     * Whether we can actually encrypt secrets.
     *
     * We need both `isEncryptionAvailable` and `isAsyncEncryptionAvailable` to be true to be able to encrypt secrets.
     */
    private async canEncrypt(): Promise<boolean> {
        // TODO: `isEncryptionAvailable` is removed in Electron 45/46. Before upgrading, find another way to spot a
        // Mac with no usable keychain (e.g. a test `encryptStringAsync`), since `isAsyncEncryptionAvailable` still
        // reports true there and every secret would become unstorable.
        if (!safeStorage.isEncryptionAvailable()) return false;
        try {
            return await safeStorage.isAsyncEncryptionAvailable();
        } catch (e) {
            console.error("Failed to initialise the async safeStorage encryptor", e);
            return false;
        }
    }

    /**
     * Normalise the backend to a sane value (exclude `unknown`), respect forcePlaintext mode,
     * and ensure that if an encrypted backend is picked that encryption is available, falling back to plaintext if not.
     * @param forcePlaintext - whether to force plaintext mode
     * @private
     */
    private async chooseBackend(forcePlaintext: boolean): Promise<SaneSafeStorageBackend> {
        if (forcePlaintext) {
            return "plaintext";
        }

        if (process.platform === "linux") {
            // The following enables plain text encryption if the backend used is basic_text.
            // It has no significance for any other backend.
            // We do this early so that in case we end up using the basic_text backend (either because that's the only one available
            // or as a fallback when the configured backend lacks encryption support), encryption is already turned on.
            safeStorage.setUsePlainTextEncryption(true);

            // Linux safeStorage support is hellish, the support varies on the Desktop Environment used rather than the store itself.
            // https://github.com/electron/electron/issues/39789 https://github.com/microsoft/vscode/issues/185212
            const selectedBackend = safeStorage.getSelectedStorageBackend();

            if (selectedBackend === "unknown" || !(await this.canEncrypt())) {
                return "plaintext";
            }
            return selectedBackend;
        }

        return (await this.canEncrypt()) ? "system" : "plaintext";
    }

    /**
     * Prepare the safeStorage backend for use.
     *
     * This will relaunch the app in some cases, in which case it will return false and the caller should abort startup.
     *
     * @param electronSession - The Electron session to use for storage (will be used to clear storage if necessary).
     * @returns true if safeStorage was initialised successfully or false if the app will be relaunched
     */
    public async prepareSafeStorage(electronSession: Session): Promise<boolean> {
        this.safeStorageReadyPromise = this.reallyPrepareSafeStorage(electronSession);
        return this.safeStorageReadyPromise;
    }

    private async reallyPrepareSafeStorage(electronSession: Session): Promise<boolean> {
        await app.whenReady();

        // The backend the existing data is written with if any
        let existingSafeStorageBackend = this.get("safeStorageBackend");
        // The backend and encryption status of the currently loaded backend
        const backend = await this.chooseBackend(this.mode === Mode.ForcePlaintext);

        // On macOS, no encryption while the app's keychain item exists means that the item can't be read: the user
        // denied access, or a build of the app signed differently created it. The dialogs below would give Linux
        // keyring advice, or clear the data but keep the unreadable item, which asks for access again on every launch.
        if (
            process.platform === "darwin" &&
            this.mode === Mode.Encrypted &&
            backend === "plaintext" &&
            existingSafeStorageBackend !== "plaintext" &&
            hasSafeStorageKeychainItem(app.getName())
        ) {
            // This will either relaunch the app or throw an exception
            await this.consultUserKeychainItemUnreadable(electronSession);
            return false;
        }

        // Handle migrations
        if (existingSafeStorageBackend) {
            if (existingSafeStorageBackend === "basic_text" && backend !== "plaintext" && backend !== "basic_text") {
                this.prepareMigrateBasicTextToPlaintext();
                return false;
            }

            if (this.get("safeStorageBackendMigrate") && backend === "basic_text") {
                await this.migrateBasicTextToPlaintext();
                return false;
            }

            if (existingSafeStorageBackend === "plaintext" && backend !== "plaintext") {
                await this.migratePlaintextToEncrypted(backend);
                // Ensure we update existingSafeStorageBackend so we don't fall into the "backend changed" clause below
                existingSafeStorageBackend = this.get("safeStorageBackend");
            }
        }

        if (!existingSafeStorageBackend) {
            // First launch of the app or first launch since the update
            if (this.mode === Mode.Encrypted && (backend === "plaintext" || backend === "basic_text")) {
                // Ask the user for consent to use a degraded mode
                await this.consultUserConsentDegradedMode(backend);
            }
            // Store the backend used for the safeStorage data so we can detect if it changes, and we know how the data is encoded
            this.recordSafeStorageBackend(backend);
        } else if (existingSafeStorageBackend !== backend) {
            // We already appear to have started using a backend other than the one that we picked, so
            // set the override flag and relaunch with the backend we were previously using, unless we
            // already have the override flag, in which case we must assume the previous backend is no
            // longer usable, in which case we should fall into the next block and warn the user we can't
            // migrate.
            console.warn(`safeStorage backend changed from ${existingSafeStorageBackend} to ${backend}`);

            if (existingSafeStorageBackend in safeStorageBackendMap && !this.get("safeStorageBackendOverride")) {
                this.set("safeStorageBackendOverride", true);
                relaunchApp();
                return false;
            } else {
                // This will either relaunch the app or throw an execption
                await this.consultUserBackendChangedUnableToMigrate(electronSession);
                return false;
            }
        }

        console.info(`Using storage mode '${this.mode}' with backend '${backend}'`);
        if (backend !== "plaintext") {
            this.secrets = new SafeStorageWriter(this);
        } else {
            this.secrets = new StorageWriter(this);
        }

        return true;
    }

    /**
     * Ask whether to start over when the macOS keychain item holding the safeStorage key can't be read.
     * Starting over deletes the item along with the app's data, so that the relaunched app creates a new key
     * without asking. Throws if the user declines, which quits the app with its data untouched.
     */
    private async consultUserKeychainItemUnreadable(electronSession: Session): Promise<void> {
        const brand = getConfig().brand;
        const { response } = await dialog.showMessageBox({
            title: _t("store|error|keychain_unreadable_title"),
            message: _t("store|error|keychain_unreadable", { brand }),
            detail: _t("store|error|keychain_unreadable_detail", { brand, name: app.getName() }),
            type: "warning",
            buttons: [_t("action|quit"), _t("store|error|keychain_unreadable_reset")],
            defaultId: 0,
            cancelId: 0,
        });
        if (response === 0) {
            throw new Error("safeStorage keychain item can't be read and user declined to start over");
        }
        if (!deleteSafeStorageKeychainItem(app.getName())) {
            throw new Error("Failed to delete the safeStorage keychain item");
        }
        await clearData(electronSession);
        relaunchApp();
    }

    private async consultUserBackendChangedUnableToMigrate(electronSession: Session): Promise<void> {
        const { response } = await dialog.showMessageBox({
            title: _t("store|error|backend_changed_title"),
            message: _t("store|error|backend_changed"),
            detail: _t("store|error|backend_changed_detail"),
            type: "question",
            buttons: [_t("common|no"), _t("common|yes")],
            defaultId: 0,
            cancelId: 0,
        });
        if (response === 0) {
            throw new Error("safeStorage backend changed and cannot migrate");
        }
        await clearData(electronSession);
        relaunchApp();
    }

    private async consultUserConsentDegradedMode(backend: "plaintext" | "basic_text"): Promise<void> {
        if (backend === "plaintext") {
            // Sometimes we may have a working backend that for some reason does not support encryption at the moment.
            // This may be because electron reported an incorrect backend or because of some known issues with the keyring itself.
            // Or the environment specified `--storage-mode=force-plaintext`.
            // In any case, when this happens, we give the user an option to use a weaker form of encryption.
            const { response } = await dialog.showMessageBox({
                title: _t("store|error|backend_no_encryption_title"),
                message: _t("store|error|backend_no_encryption"),
                detail: _t("store|error|backend_no_encryption_detail", {
                    // getSelectedStorageBackend is Linux-only; elsewhere the backend we failed to use is the system keychain
                    // See https://www.electronjs.org/docs/latest/api/safe-storage#safestoragegetselectedstoragebackend-linux
                    backend: process.platform === "linux" ? safeStorage.getSelectedStorageBackend() : "system",
                    brand: getConfig().brand,
                }),
                type: "error",
                buttons: [_t("action|cancel"), _t("store|error|unsupported_keyring_use_plaintext")],
                defaultId: 0,
                cancelId: 0,
            });
            if (response === 0) {
                throw new Error("isEncryptionAvailable=false and user rejected plaintext");
            }
        } else {
            // Electron did not identify a compatible encrypted backend, ask user for consent to degraded mode
            const { response } = await dialog.showMessageBox({
                title: _t("store|error|unsupported_keyring_title"),
                message: _t("store|error|unsupported_keyring"),
                detail: _t("store|error|unsupported_keyring_detail", {
                    brand: getConfig().brand,
                    link: "https://www.electronjs.org/docs/latest/api/safe-storage#safestoragegetselectedstoragebackend-linux",
                }),
                type: "error",
                buttons: [_t("action|cancel"), _t("store|error|unsupported_keyring_use_basic_text")],
                defaultId: 0,
                cancelId: 0,
            });
            if (response === 0) {
                throw new Error("safeStorage backend basic_text and user rejected it");
            }
        }
    }

    private recordSafeStorageBackend(backend: SafeStorageBackend): void {
        this.set("safeStorageBackend", backend);
    }

    /**
     * Linux support for upgrading the backend from basic_text to one of the encrypted backends,
     * this is quite a tricky process as the backend is not known until the app is ready & cannot be changed once it is.
     * 1. We restart the app in safeStorageBackendMigrate mode
     * 2. Now that we are in the mode which our data is written in we decrypt the data, write it back in plaintext
     *     & restart back in default backend mode,
     * 3. Finally, we load the plaintext data & encrypt it.
     */
    private prepareMigrateBasicTextToPlaintext(): void {
        console.info(`Starting safeStorage migration to ${safeStorage.getSelectedStorageBackend()}`);
        this.set("safeStorageBackendMigrate", true);
        relaunchApp();
    }
    private async migrateBasicTextToPlaintext(): Promise<void> {
        const secrets = new SafeStorageWriter(this);
        console.info("Performing safeStorage migration");
        const data = this.get("safeStorage");
        if (data) {
            // Decrypt everything up front: if any secret cannot be decrypted we must not migrate.
            // Recording "plaintext" while a secret is still ciphertext would make the next launch
            // re-encrypt that ciphertext as though it were the secret itself, silently corrupting it
            // and defeating the do-not-overwrite protection in isSecretUndecryptable.
            const decrypted = new Map<string, string | undefined>();
            try {
                for (const key in data) {
                    decrypted.set(secrets.getKey(key), await secrets.getWithoutReEncrypt(key));
                }
            } catch (e) {
                // Abort the migration with the data untouched and stick with the basic_text backend
                // (the same escape hatch as a failed backend change) so the app keeps working and no
                // secret is destroyed or corrupted.
                console.error("Aborting safeStorage migration: a secret cannot be decrypted", e);
                this.set("safeStorageBackendOverride", true);
                this.delete("safeStorageBackendMigrate");
                relaunchApp();
                return;
            }
            for (const [key, value] of decrypted) {
                if (value !== undefined) this.set(key, value);
            }
            this.recordSafeStorageBackend("plaintext");
        }
        this.delete("safeStorageBackendMigrate");
        relaunchApp();
    }

    /**
     * Encrypt secrets which were stored in plaintext, now that an encrypted backend is available.
     * @param backend - the backend picked by {@link chooseBackend}. On macOS and Windows this is "system",
     *     as `safeStorage.getSelectedStorageBackend` only exists on Linux.
     */
    private async migratePlaintextToEncrypted(backend: SaneSafeStorageBackend): Promise<void> {
        const secrets = new SafeStorageWriter(this);
        console.info(`Finishing safeStorage migration to ${backend}`);
        const data = this.get("safeStorage");
        if (data) {
            for (const key in data) {
                await secrets.set(key, data[key]);
            }
        }
        this.recordSafeStorageBackend(backend);
    }

    /**
     * Get the stored secret for the key.
     *
     * @param key The string key name.
     *
     * @returns A promise for the secret string.
     */
    public async getSecret(key: string): Promise<string | undefined> {
        await this.safeStorageReady();
        return await this.secrets!.get(key);
    }

    /**
     * Returns true if a secret is stored for the key but cannot currently be read and decrypted.
     *
     * Used to avoid destroying a recoverable secret by overwriting it with a freshly-generated one
     * when the keychain is only temporarily unavailable. Fails closed: any error while reading an
     * existing secret counts as undecryptable, so callers never overwrite a secret this method
     * cannot prove is safe to replace. See element-web#32521 / #32715.
     *
     * @param key The string key name.
     */
    public async isSecretUndecryptable(key: string): Promise<boolean> {
        await this.safeStorageReady();
        if (!this.secrets!.has(key)) return false;
        try {
            await this.secrets!.get(key);
            return false;
        } catch (e) {
            if (!(e instanceof SafeStorageDecryptionError)) {
                console.error("Unexpected error reading existing secret; treating it as undecryptable", e);
            }
            return true;
        }
    }

    /**
     * Add the secret for the key to the keychain.
     *
     * @param key The string key name.
     * @param secret The string password.
     *
     * @returns A promise for the set password completion.
     */
    public async setSecret(key: string, secret: string): Promise<void> {
        await this.safeStorageReady();
        await this.secrets!.set(key, secret);
    }

    /**
     * Delete the stored password for the key.
     *
     * @param key The string key name.
     */
    public async deleteSecret(key: string): Promise<void> {
        await this.safeStorageReady();
        this.secrets!.delete(key);
    }
}

export default Store;
