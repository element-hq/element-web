/*
Copyright 2026 New Vector Ltd.
Copyright 2026 hayaksi1

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { expect, describe, it, beforeAll, beforeEach, vi, MockInstance, afterEach } from "vitest";
import { app, dialog, safeStorage } from "electron";

import Store, { Mode, SafeStorageDecryptionError, clearData } from "./store.js";
import { deleteSafeStorageKeychainItem, hasSafeStorageKeychainItem } from "./macos-keychain.js";
import { mainProcessLog } from "./main-process-log.js";

vi.mock("./macos-keychain.js", () => ({
    hasSafeStorageKeychainItem: vi.fn(() => false),
    deleteSafeStorageKeychainItem: vi.fn(() => true),
}));

// In-memory ElectronStore replacement so the tests don't touch the filesystem or real config.
const backing = new Map<string, unknown>();
vi.mock("electron-store", () => {
    // No constructor: the options ElectronStore is handed are irrelevant to this fake, so an empty
    // one would exist only to swallow them — which oxlint's no-useless-constructor rejects.
    class MockElectronStore {
        public get(key: string, defaultValue?: unknown): unknown {
            return backing.has(key) ? backing.get(key) : defaultValue;
        }
        public set(key: string, value: unknown): void {
            backing.set(key, value);
        }
        public has(key: string): boolean {
            return backing.has(key);
        }
        public delete(key: string): void {
            backing.delete(key);
        }
        public clear(): void {
            backing.clear();
        }
    }
    return { default: MockElectronStore };
});

vi.mock("./language-helper.js", () => ({
    _t: (key: string): string => key,
}));

// store.ts reads getConfig().brand for the degraded-mode dialogs. The real config module only
// populates itself in loadConfig(), which these tests never run, so stub it out.
vi.mock("./config.js", () => ({
    getConfig: (): { brand: string } => ({ brand: "Element" }),
}));

// A reversible "encryption" so we control exactly when decryption fails.
const PREFIX = "enc:";
// Ciphertext only the synchronous API can decrypt, like secrets written before the switch to the
// asynchronous API on Linux, where the two can use different keyring entries.
const LEGACY_PREFIX = "legacy:";
const decryptLegacy = (buf: Buffer): string => {
    const s = buf.toString("utf8");
    if (!s.startsWith(LEGACY_PREFIX)) throw new Error("Failed to decrypt");
    return s.slice(LEGACY_PREFIX.length);
};
vi.mock("electron", () => ({
    app: {
        whenReady: vi.fn(() => Promise.resolve()),
        getName: vi.fn(() => "Element"),
        getPath: vi.fn(() => "/tmp/element-test"),
        relaunch: vi.fn(),
        exit: vi.fn(),
        commandLine: { appendSwitch: vi.fn() },
    },
    dialog: {
        showMessageBox: vi.fn(() => Promise.resolve({ response: 1 })),
    },
    safeStorage: {
        isEncryptionAvailable: vi.fn(() => true),
        isAsyncEncryptionAvailable: vi.fn(() => Promise.resolve(true)),
        getSelectedStorageBackend: vi.fn(() => "basic_text"),
        setUsePlainTextEncryption: vi.fn(),
        encryptStringAsync: vi.fn((plaintext: string) => Promise.resolve(Buffer.from(PREFIX + plaintext, "utf8"))),
        decryptStringAsync: vi.fn((buf: Buffer) => {
            const s = buf.toString("utf8");
            if (!s.startsWith(PREFIX)) return Promise.reject(new Error("Failed to decrypt"));
            return Promise.resolve({ result: s.slice(PREFIX.length), shouldReEncrypt: false });
        }),
        decryptString: vi.fn((buf: Buffer) => decryptLegacy(buf)),
    },
}));

const KEY = "@alice:example.org|DEVICEID";
// The key `KEY` is stored under: dots are not legal in an electron-store path segment.
const STORED_KEY = "safeStorage.@alice:example-org|DEVICEID";
const SESSION = {} as unknown as Electron.Session;

const encrypted = (secret: string): string => Buffer.from(PREFIX + secret, "utf8").toString("base64");
const legacyEncrypted = (secret: string): string => Buffer.from(LEGACY_PREFIX + secret, "utf8").toString("base64");

/**
 * Drop the Store singleton so a test can build one with a different mode, platform or on-disk
 * state. Store.initialize refuses to run twice, and prepareSafeStorage is what we want to exercise.
 */
const freshStore = (mode?: Mode): Store => {
    (Store as unknown as { internalInstance?: Store }).internalInstance = undefined;
    return Store.initialize(mode);
};

let platformSpy: MockInstance<() => NodeJS.Platform> | undefined;

/**
 * Pin what process.platform reports for the rest of the test.
 *
 * Every test which builds a Store must do this rather than inherit the host's platform:
 * chooseBackend takes a completely different path on Linux, so an inherited platform makes a test
 * pass on a macOS dev machine and fail on a Linux CI runner. The ambient value is not trustworthy
 * either - other test files in this project mock process.platform without restoring it, and vitest
 * shares one process between the files in a worker.
 */
const usePlatform = (platform: NodeJS.Platform): void => {
    restorePlatform();
    platformSpy = vi.spyOn(process, "platform", "get").mockReturnValue(platform);
};

const restorePlatform = (): void => {
    platformSpy?.mockRestore();
    platformSpy = undefined;
};

describe("Store secret encryption (safeStorage)", () => {
    let store: Store;

    beforeAll(async () => {
        // On Linux with getSelectedStorageBackend mocked to "basic_text" this walks the
        // degraded-mode path and takes the mocked dialog's "use basic_text" answer.
        usePlatform("linux");
        try {
            store = Store.initialize(undefined);
            await store.prepareSafeStorage(SESSION);
        } finally {
            restorePlatform();
        }
    });

    beforeEach(() => {
        // Default to a non-Linux platform; the tests which exercise the Linux paths say so.
        usePlatform("darwin");
        backing.clear();
        vi.mocked(safeStorage.decryptStringAsync).mockClear();
        vi.mocked(safeStorage.encryptStringAsync).mockClear();
        vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(true);
        vi.mocked(safeStorage.isAsyncEncryptionAvailable).mockResolvedValue(true);
        vi.mocked(safeStorage.getSelectedStorageBackend).mockReturnValue("basic_text");
        // Restore the default reversible decrypt implementation between tests.
        vi.mocked(safeStorage.decryptStringAsync).mockImplementation((buf: Buffer) => {
            const s = buf.toString("utf8");
            if (!s.startsWith(PREFIX)) return Promise.reject(new Error("Failed to decrypt"));
            return Promise.resolve({ result: s.slice(PREFIX.length), shouldReEncrypt: false });
        });
        vi.mocked(safeStorage.decryptString).mockReset().mockImplementation(decryptLegacy);
    });

    afterEach(() => {
        restorePlatform();
    });

    it("round-trips a stored secret", async () => {
        await store.setSecret(KEY, "s3cr3t");
        await expect(store.getSecret(KEY)).resolves.toBe("s3cr3t");
    });

    it("returns undefined when no secret is stored", async () => {
        await expect(store.getSecret(KEY)).resolves.toBeUndefined();
    });

    describe("concurrent writes to the same key", () => {
        /**
         * Make the next encryptStringAsync call wait until the returned function is called, so a
         * test can finish other writes while that one is still encrypting.
         */
        const holdNextEncryption = (): (() => void) => {
            let release!: () => void;
            const released = new Promise<void>((resolve) => (release = resolve));
            vi.mocked(safeStorage.encryptStringAsync).mockImplementationOnce(async (plaintext: string) => {
                await released;
                return Buffer.from(PREFIX + plaintext, "utf8");
            });
            return release;
        };

        it("keeps the later secret when an earlier set finishes encrypting last", async () => {
            const release = holdNextEncryption();
            const first = store.setSecret(KEY, "first");
            const second = store.setSecret(KEY, "second");
            await second;
            release();
            await first;

            expect(backing.get(STORED_KEY)).toBe(encrypted("second"));
        });

        it("does not recreate a secret deleted while it was still being encrypted", async () => {
            const release = holdNextEncryption();
            const set = store.setSecret(KEY, "s3cr3t");
            await store.deleteSecret(KEY);
            release();
            await set;

            expect(backing.has(STORED_KEY)).toBe(false);
        });

        it("stores a secret set after a delete which superseded an earlier set", async () => {
            const release = holdNextEncryption();
            const first = store.setSecret(KEY, "first");
            await store.deleteSecret(KEY);
            await store.setSecret(KEY, "second");
            release();
            await first;

            await expect(store.getSecret(KEY)).resolves.toBe("second");
        });

        /**
         * Make the next decryptStringAsync call ask for the secret to be re-encrypted, and wait until
         * the returned `release` is called. `decrypting` resolves once the decryption has started.
         */
        const holdNextReEncryptingDecryption = (): { decrypting: Promise<void>; release: () => void } => {
            let release!: () => void;
            const released = new Promise<void>((resolve) => (release = resolve));
            let started!: () => void;
            const decrypting = new Promise<void>((resolve) => (started = resolve));
            vi.mocked(safeStorage.decryptStringAsync).mockImplementationOnce(async (buf: Buffer) => {
                started();
                await released;
                return { result: buf.toString("utf8").slice(PREFIX.length), shouldReEncrypt: true };
            });
            return { decrypting, release };
        };

        it("does not recreate a secret deleted while a read was re-encrypting it", async () => {
            await store.setSecret(KEY, "s3cr3t");
            const { decrypting, release } = holdNextReEncryptingDecryption();
            const read = store.getSecret(KEY);
            await decrypting;
            await store.deleteSecret(KEY);
            release();

            await expect(read).resolves.toBe("s3cr3t");
            expect(backing.has(STORED_KEY)).toBe(false);
        });

        it("keeps a secret set while a read was re-encrypting the old one", async () => {
            await store.setSecret(KEY, "old");
            const { decrypting, release } = holdNextReEncryptingDecryption();
            const read = store.getSecret(KEY);
            await decrypting;
            await store.setSecret(KEY, "new");
            release();

            await expect(read).resolves.toBe("old");
            expect(backing.get(STORED_KEY)).toBe(encrypted("new"));
        });

        it("still stores later secrets after an encryption fails", async () => {
            vi.mocked(safeStorage.encryptStringAsync).mockRejectedValueOnce(new Error("keychain unavailable"));
            await expect(store.setSecret(KEY, "first")).rejects.toThrow("keychain unavailable");

            await store.setSecret(KEY, "second");
            await expect(store.getSecret(KEY)).resolves.toBe("second");
        });
    });

    it("throws SafeStorageDecryptionError when the stored secret cannot be decrypted", async () => {
        await store.setSecret(KEY, "s3cr3t");
        // Simulate a transient keychain failure (e.g. keychain locked / ACL invalidated by re-sign).
        vi.mocked(safeStorage.decryptStringAsync).mockImplementationOnce(() =>
            Promise.reject(new Error("keychain unavailable")),
        );

        await expect(store.getSecret(KEY)).rejects.toBeInstanceOf(SafeStorageDecryptionError);
    });

    it("re-encrypts a secret when safeStorage reports the key has been rotated", async () => {
        await store.setSecret(KEY, "s3cr3t");

        // safeStorage decrypted with the old key and wants the secret written back under the new one.
        vi.mocked(safeStorage.decryptStringAsync).mockImplementationOnce(() =>
            Promise.resolve({ result: "s3cr3t", shouldReEncrypt: true }),
        );
        const rotated = Buffer.from("rotated", "utf8");
        vi.mocked(safeStorage.encryptStringAsync).mockResolvedValueOnce(rotated);

        await expect(store.getSecret(KEY)).resolves.toBe("s3cr3t");
        expect(safeStorage.encryptStringAsync).toHaveBeenLastCalledWith("s3cr3t");
        expect(backing.get(STORED_KEY)).toBe(rotated.toString("base64"));
    });

    it("still returns the secret when re-encrypting it fails", async () => {
        await store.setSecret(KEY, "s3cr3t");
        vi.mocked(safeStorage.decryptStringAsync).mockImplementationOnce(() =>
            Promise.resolve({ result: "s3cr3t", shouldReEncrypt: true }),
        );
        vi.mocked(safeStorage.encryptStringAsync).mockImplementationOnce(() =>
            Promise.reject(new Error("keychain unavailable")),
        );

        await expect(store.getSecret(KEY)).resolves.toBe("s3cr3t");
        expect(backing.get(STORED_KEY)).toBe(encrypted("s3cr3t"));
    });

    describe("isSecretUndecryptable", () => {
        it("is false when no secret is stored", async () => {
            await expect(store.isSecretUndecryptable(KEY)).resolves.toBe(false);
        });

        it("is false when the stored secret decrypts correctly", async () => {
            await store.setSecret(KEY, "s3cr3t");
            await expect(store.isSecretUndecryptable(KEY)).resolves.toBe(false);
        });

        it("is true when a stored secret exists but cannot be decrypted", async () => {
            await store.setSecret(KEY, "s3cr3t");
            vi.mocked(safeStorage.decryptStringAsync).mockImplementationOnce(() =>
                Promise.reject(new Error("keychain unavailable")),
            );
            await expect(store.isSecretUndecryptable(KEY)).resolves.toBe(true);
        });

        it("fails closed: is true when reading an existing secret fails with an unexpected error", async () => {
            await store.setSecret(KEY, "s3cr3t");
            // An error from the storage layer itself, not a decryption failure: the guard must not
            // report the secret as safe to overwrite when it cannot prove it is.
            const getSpy = vi.spyOn(store, "get").mockImplementationOnce(() => {
                throw new Error("storage layer exploded");
            });
            try {
                await expect(store.isSecretUndecryptable(KEY)).resolves.toBe(true);
            } finally {
                getSpy.mockRestore();
            }
        });
    });

    describe("secrets only the synchronous API can decrypt", () => {
        beforeEach(() => {
            usePlatform("linux");
            backing.set(STORED_KEY, legacyEncrypted("s3cr3t"));
        });

        it("decrypts them with the synchronous API on Linux", async () => {
            await expect(store.getSecret(KEY)).resolves.toBe("s3cr3t");
            expect(safeStorage.decryptString).toHaveBeenCalled();
        });

        it("re-encrypts them with the asynchronous API, which outlives the synchronous one", async () => {
            await store.getSecret(KEY);

            expect(backing.get(STORED_KEY)).toBe(encrypted("s3cr3t"));
            // Now readable without the synchronous API.
            vi.mocked(safeStorage.decryptString).mockClear();
            await expect(store.getSecret(KEY)).resolves.toBe("s3cr3t");
            expect(safeStorage.decryptString).not.toHaveBeenCalled();
        });

        it("is not reported as undecryptable", async () => {
            await expect(store.isSecretUndecryptable(KEY)).resolves.toBe(false);
        });

        it("throws SafeStorageDecryptionError, leaving the ciphertext untouched, when neither API can decrypt", async () => {
            const undecryptable = Buffer.from("not-decryptable", "utf8").toString("base64");
            backing.set(STORED_KEY, undecryptable);

            await expect(store.getSecret(KEY)).rejects.toBeInstanceOf(SafeStorageDecryptionError);
            expect(backing.get(STORED_KEY)).toBe(undecryptable);
        });

        it("does not try the synchronous API outside Linux", async () => {
            usePlatform("darwin");

            await expect(store.getSecret(KEY)).rejects.toBeInstanceOf(SafeStorageDecryptionError);
            expect(safeStorage.decryptString).not.toHaveBeenCalled();
            expect(backing.get(STORED_KEY)).toBe(legacyEncrypted("s3cr3t"));
        });
    });

    describe("backend selection", () => {
        it("uses the encrypted system backend when async encryption is available", async () => {
            usePlatform("darwin");

            const store = freshStore();
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);
            expect(backing.get("safeStorageBackend")).toBe("system");
        });

        it("falls back to plaintext when async encryption is unavailable", async () => {
            usePlatform("darwin");
            vi.mocked(safeStorage.isAsyncEncryptionAvailable).mockResolvedValue(false);

            const store = freshStore();
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

            expect(backing.get("safeStorageBackend")).toBe("plaintext");
        });

        // A machine with no usable keychain - a GitHub Actions macOS runner, for instance - reports
        // false here while the async probe does not, so both have to be consulted. Picking an
        // encrypted backend on such a machine leaves every secret unstorable.
        it("falls back to plaintext when the OS reports no encryption at all", async () => {
            usePlatform("darwin");
            vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);

            const store = freshStore();
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

            expect(backing.get("safeStorageBackend")).toBe("plaintext");
            await store.setSecret(KEY, "s3cr3t");
            await expect(store.getSecret(KEY)).resolves.toBe("s3cr3t");
        });

        it("falls back to plaintext when the async encryptor fails to initialise", async () => {
            usePlatform("darwin");
            vi.mocked(safeStorage.isAsyncEncryptionAvailable).mockRejectedValue(new Error("no keychain"));

            const store = freshStore();
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

            expect(backing.get("safeStorageBackend")).toBe("plaintext");
        });

        it("uses the keyring Linux reports when it supports async encryption", async () => {
            usePlatform("linux");
            vi.mocked(safeStorage.getSelectedStorageBackend).mockReturnValue("gnome_libsecret");

            const store = freshStore();
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

            expect(backing.get("safeStorageBackend")).toBe("gnome_libsecret");
            // Set up front so that a fallback to basic_text is already encrypted, see chooseBackend.
            expect(safeStorage.setUsePlainTextEncryption).toHaveBeenCalledWith(true);
        });

        it("falls back to plaintext when Linux reports an unknown keyring", async () => {
            usePlatform("linux");
            vi.mocked(safeStorage.getSelectedStorageBackend).mockReturnValue("unknown");

            const store = freshStore();
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

            expect(backing.get("safeStorageBackend")).toBe("plaintext");
        });

        it("falls back to plaintext when the Linux keyring cannot encrypt", async () => {
            usePlatform("linux");
            vi.mocked(safeStorage.getSelectedStorageBackend).mockReturnValue("gnome_libsecret");
            vi.mocked(safeStorage.isAsyncEncryptionAvailable).mockResolvedValue(false);

            const store = freshStore();
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

            expect(backing.get("safeStorageBackend")).toBe("plaintext");
        });
    });

    describe("plaintext storage", () => {
        it("round-trips a secret without going near safeStorage", async () => {
            const store = freshStore(Mode.ForcePlaintext);
            await store.prepareSafeStorage(SESSION);

            await store.setSecret(KEY, "s3cr3t");

            expect(backing.get(STORED_KEY)).toBe("s3cr3t");
            await expect(store.getSecret(KEY)).resolves.toBe("s3cr3t");
            expect(safeStorage.encryptStringAsync).not.toHaveBeenCalled();
            expect(safeStorage.decryptStringAsync).not.toHaveBeenCalled();
        });

        it("reports a missing secret as absent rather than undecryptable", async () => {
            const store = freshStore(Mode.ForcePlaintext);
            await store.prepareSafeStorage(SESSION);

            await expect(store.getSecret(KEY)).resolves.toBeUndefined();
            await expect(store.isSecretUndecryptable(KEY)).resolves.toBe(false);
        });
    });

    describe("plaintext -> encrypted migration", () => {
        beforeEach(() => {
            usePlatform("linux");
            vi.mocked(safeStorage.getSelectedStorageBackend).mockReturnValue("gnome_libsecret");
            backing.set("safeStorageBackend", "plaintext");
        });

        it("encrypts existing plaintext secrets once an encrypted backend is available", async () => {
            backing.set("safeStorage", { good: "goodsecret" });
            backing.set("safeStorage.good", "goodsecret");

            const store = freshStore();
            // Migrating in place, so startup continues rather than relaunching.
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

            expect(backing.get("safeStorage.good")).toBe(encrypted("goodsecret"));
            expect(backing.get("safeStorageBackend")).toBe("gnome_libsecret");
            await expect(store.getSecret("good")).resolves.toBe("goodsecret");
        });

        it.each(["darwin", "win32"] as const)(
            "encrypts existing plaintext secrets with the system backend on %s",
            async (platform) => {
                usePlatform(platform);
                // getSelectedStorageBackend is Linux-only; calling it throws on all other platforms
                vi.mocked(safeStorage.getSelectedStorageBackend)
                    .mockClear()
                    .mockImplementation(() => {
                        throw new Error("getSelectedStorageBackend is not available on this platform");
                    });
                backing.set("safeStorage", { good: "goodsecret" });
                backing.set("safeStorage.good", "goodsecret");

                const store = freshStore();
                await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

                expect(safeStorage.getSelectedStorageBackend).not.toHaveBeenCalled();
                expect(backing.get("safeStorage.good")).toBe(encrypted("goodsecret"));
                expect(backing.get("safeStorageBackend")).toBe("system");
                await expect(store.getSecret("good")).resolves.toBe("goodsecret");
            },
        );

        it("does nothing when there are no secrets to migrate", async () => {
            const store = freshStore();
            await expect(store.prepareSafeStorage(SESSION)).resolves.toBe(true);

            expect(backing.get("safeStorageBackend")).toBe("gnome_libsecret");
            expect(safeStorage.encryptStringAsync).not.toHaveBeenCalled();
        });
    });

    describe("basic_text -> plaintext migration", () => {
        // The migration runs on a relaunch into the basic_text backend with safeStorageBackendMigrate
        // set, so drive it through prepareSafeStorage exactly as that relaunch does.
        const migrate = async (): Promise<void> => {
            const migrating = freshStore();
            // The migration always ends in a relaunch, so startup is told to abort.
            await expect(migrating.prepareSafeStorage(SESSION)).resolves.toBe(false);
        };

        const GOOD_CIPHERTEXT = encrypted("goodsecret");
        const BAD_CIPHERTEXT = Buffer.from("not-decryptable", "utf8").toString("base64");

        beforeEach(() => {
            usePlatform("linux");
            backing.set("safeStorageBackend", "basic_text");
            backing.set("safeStorageBackendMigrate", true);
        });

        it("migrates all secrets to plaintext and records the plaintext backend", async () => {
            backing.set("safeStorage", { good: GOOD_CIPHERTEXT });
            backing.set("safeStorage.good", GOOD_CIPHERTEXT);

            await migrate();

            expect(backing.get("safeStorage.good")).toBe("goodsecret");
            expect(backing.get("safeStorageBackend")).toBe("plaintext");
            expect(backing.get("safeStorageBackendOverride")).toBeUndefined();
            expect(backing.has("safeStorageBackendMigrate")).toBe(false);
            expect(app.relaunch).toHaveBeenCalled();
        });

        it("migrates secrets only the synchronous API can decrypt", async () => {
            const LEGACY_CIPHERTEXT = legacyEncrypted("legacysecret");
            backing.set("safeStorage", { legacy: LEGACY_CIPHERTEXT });
            backing.set("safeStorage.legacy", LEGACY_CIPHERTEXT);

            await migrate();

            expect(backing.get("safeStorage.legacy")).toBe("legacysecret");
            expect(backing.get("safeStorageBackend")).toBe("plaintext");
        });

        it("defers the whole migration when any secret cannot be decrypted", async () => {
            backing.set("safeStorage", { good: GOOD_CIPHERTEXT, bad: BAD_CIPHERTEXT });
            backing.set("safeStorage.good", GOOD_CIPHERTEXT);
            backing.set("safeStorage.bad", BAD_CIPHERTEXT);

            await migrate();

            // Nothing may be rewritten: recording "plaintext" while `bad` is still ciphertext would
            // make the next launch re-encrypt the ciphertext as though it were the secret itself,
            // silently corrupting it and defeating the do-not-overwrite protection.
            expect(backing.get("safeStorage.good")).toBe(GOOD_CIPHERTEXT);
            expect(backing.get("safeStorage.bad")).toBe(BAD_CIPHERTEXT);
            expect(backing.get("safeStorageBackend")).toBe("basic_text");
            // Sticks with the working basic_text backend instead of retrying the migration forever.
            expect(backing.get("safeStorageBackendOverride")).toBe(true);
            expect(backing.has("safeStorageBackendMigrate")).toBe(false);
            expect(app.relaunch).toHaveBeenCalled();
        });

        it("does not re-encrypt any secret when the migration is deferred", async () => {
            backing.set("safeStorage", { good: GOOD_CIPHERTEXT, bad: BAD_CIPHERTEXT });
            backing.set("safeStorage.good", GOOD_CIPHERTEXT);
            backing.set("safeStorage.bad", BAD_CIPHERTEXT);
            // safeStorage asks for `good` to be re-encrypted, but `bad` aborts the migration.
            vi.mocked(safeStorage.decryptStringAsync).mockResolvedValueOnce({
                result: "goodsecret",
                shouldReEncrypt: true,
            });

            await migrate();

            expect(backing.get("safeStorage.good")).toBe(GOOD_CIPHERTEXT);
            expect(safeStorage.encryptStringAsync).not.toHaveBeenCalled();
        });
    });

    describe("clearData", () => {
        it("clears the store and flushes then clears the session's storage data", async () => {
            const clearLog = vi.spyOn(mainProcessLog, "clear");
            backing.set("fakeDataItem", false);
            const electronSession = {
                flushStorageData: vi.fn(),
                clearStorageData: vi.fn(),
            } as unknown as Electron.Session;

            await clearData(electronSession);

            expect(backing.size).toBe(0);
            expect(clearLog).toHaveBeenCalled();
            expect(electronSession.flushStorageData).toHaveBeenCalled();
            expect(electronSession.clearStorageData).toHaveBeenCalled();
            clearLog.mockRestore();
        });
    });

    describe("prepareSafeStorage backend changed and unable to migrate", () => {
        beforeEach(() => {
            backing.set("safeStorageBackend", "not-a-valid-backend");
            vi.mocked(app.relaunch).mockClear();
            vi.mocked(app.exit).mockClear();
        });

        it("throws and leaves data untouched when the user declines", async () => {
            vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({
                response: 0,
            } as Electron.MessageBoxReturnValue);
            backing.set("fakeDataItem", true);
            const electronSession = {
                flushStorageData: vi.fn(),
                clearStorageData: vi.fn(),
            } as unknown as Electron.Session;

            await expect(store.prepareSafeStorage(electronSession)).rejects.toThrow(
                "safeStorage backend changed and cannot migrate",
            );

            expect(backing.get("fakeDataItem")).toBe(true);
            expect(electronSession.flushStorageData).not.toHaveBeenCalled();
            expect(app.relaunch).not.toHaveBeenCalled();
        });

        it("clears data and relaunches when the user accepts", async () => {
            vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({
                response: 1,
            } as Electron.MessageBoxReturnValue);
            backing.set("fakeDataItem", true);
            const electronSession = {
                flushStorageData: vi.fn(),
                clearStorageData: vi.fn(),
            } as unknown as Electron.Session;

            await expect(store.prepareSafeStorage(electronSession)).resolves.toBe(false);

            expect(backing.size).toBe(0);
            expect(electronSession.flushStorageData).toHaveBeenCalled();
            expect(electronSession.clearStorageData).toHaveBeenCalled();
            expect(app.relaunch).toHaveBeenCalled();
            expect(app.exit).toHaveBeenCalled();
        });
    });

    describe("macOS keychain item that can't be read", () => {
        const electronSession = (): Electron.Session =>
            ({ flushStorageData: vi.fn(), clearStorageData: vi.fn() }) as unknown as Electron.Session;

        beforeEach(() => {
            usePlatform("darwin");
            vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);
            vi.mocked(hasSafeStorageKeychainItem).mockReturnValue(true);
            vi.mocked(deleteSafeStorageKeychainItem).mockClear().mockReturnValue(true);
            vi.mocked(dialog.showMessageBox).mockClear();
            vi.mocked(app.relaunch).mockClear();
        });

        afterEach(() => {
            vi.mocked(hasSafeStorageKeychainItem).mockReturnValue(false);
        });

        it.each([undefined, "system"])(
            "quits, leaving the data and the keychain item alone, when the user declines (stored backend %s)",
            async (storedBackend) => {
                if (storedBackend) backing.set("safeStorageBackend", storedBackend);
                backing.set("fakeDataItem", true);
                vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({
                    response: 0,
                } as Electron.MessageBoxReturnValue);
                const session = electronSession();

                await expect(store.prepareSafeStorage(session)).rejects.toThrow("declined to start over");

                expect(dialog.showMessageBox).toHaveBeenCalledWith(
                    expect.objectContaining({ title: "store|error|keychain_unreadable_title" }),
                );
                expect(deleteSafeStorageKeychainItem).not.toHaveBeenCalled();
                expect(backing.get("fakeDataItem")).toBe(true);
                expect(session.clearStorageData).not.toHaveBeenCalled();
                expect(app.relaunch).not.toHaveBeenCalled();
            },
        );

        it("deletes the keychain item, clears the data and relaunches when the user starts over", async () => {
            backing.set("safeStorageBackend", "system");
            vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({
                response: 1,
            } as Electron.MessageBoxReturnValue);
            const session = electronSession();

            await expect(store.prepareSafeStorage(session)).resolves.toBe(false);

            expect(deleteSafeStorageKeychainItem).toHaveBeenCalledWith("Element");
            expect(backing.size).toBe(0);
            expect(session.clearStorageData).toHaveBeenCalled();
            expect(app.relaunch).toHaveBeenCalled();
        });

        it("keeps the data when the keychain item can't be deleted", async () => {
            backing.set("fakeDataItem", true);
            vi.mocked(deleteSafeStorageKeychainItem).mockReturnValue(false);
            vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({
                response: 1,
            } as Electron.MessageBoxReturnValue);
            const session = electronSession();

            await expect(store.prepareSafeStorage(session)).rejects.toThrow("Failed to delete");

            expect(backing.get("fakeDataItem")).toBe(true);
            expect(session.clearStorageData).not.toHaveBeenCalled();
            expect(app.relaunch).not.toHaveBeenCalled();
        });

        it("asks for consent to plaintext as before when there is no keychain item", async () => {
            vi.mocked(hasSafeStorageKeychainItem).mockReturnValue(false);
            vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({
                response: 0,
            } as Electron.MessageBoxReturnValue);

            await expect(store.prepareSafeStorage(electronSession())).rejects.toThrow("user rejected plaintext");
            expect(dialog.showMessageBox).toHaveBeenCalledWith(
                expect.objectContaining({ title: "store|error|backend_no_encryption_title" }),
            );
        });

        it("keeps using the plaintext storage the user chose", async () => {
            backing.set("safeStorageBackend", "plaintext");

            await expect(store.prepareSafeStorage(electronSession())).resolves.toBe(true);
            expect(dialog.showMessageBox).not.toHaveBeenCalled();
            expect(deleteSafeStorageKeychainItem).not.toHaveBeenCalled();
        });
    });

    describe("degraded mode consent", () => {
        const consult = (backend: "plaintext" | "basic_text"): Promise<void> =>
            (
                store as unknown as {
                    consultUserConsentDegradedMode(backend: string): Promise<void>;
                }
            ).consultUserConsentDegradedMode(backend);

        beforeEach(() => {
            vi.mocked(dialog.showMessageBox).mockClear();
            vi.mocked(safeStorage.getSelectedStorageBackend).mockClear();
            // getSelectedStorageBackend is Linux-only; calling this method throws on all other platforms
            // See https://www.electronjs.org/docs/latest/api/safe-storage#safestoragegetselectedstoragebackend-linux
            vi.mocked(safeStorage.getSelectedStorageBackend).mockImplementation(() => {
                throw new Error("getSelectedStorageBackend is not available on this platform");
            });
        });

        it.each(["darwin", "win32"] as const)("does not query the Linux-only backend on %s", async (platform) => {
            vi.spyOn(process, "platform", "get").mockReturnValue(platform);

            await consult("plaintext");

            expect(safeStorage.getSelectedStorageBackend).not.toHaveBeenCalled();
            expect(dialog.showMessageBox).toHaveBeenCalled();
        });

        it("queries the selected keyring backend on Linux", async () => {
            vi.spyOn(process, "platform", "get").mockReturnValue("linux");
            vi.mocked(safeStorage.getSelectedStorageBackend).mockReturnValue("kwallet6");

            await consult("plaintext");

            expect(safeStorage.getSelectedStorageBackend).toHaveBeenCalled();
        });

        it("throws when the user rejects plaintext", async () => {
            vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
            vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({
                response: 0,
            } as Electron.MessageBoxReturnValue);

            await expect(consult("plaintext")).rejects.toThrow("user rejected plaintext");
        });
    });
});
