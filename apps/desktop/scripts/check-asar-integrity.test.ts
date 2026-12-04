/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createHash } from "node:crypto";
import * as fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPackage, getRawHeader } from "@electron/asar";
import { FuseState, FuseV1Options } from "@electron/fuses";
import { type AfterPackContext, type BuildResult, Platform } from "electron-builder";
import { NtExecutable, NtExecutableResource } from "resedit";

import { assertAsarIntegrity, checkAsarIntegrity, getPackagedAppPath } from "./check-asar-integrity.ts";
import type { Exec } from "./exec.ts";

/** The marker @electron/fuses looks for in the Electron binary, followed by the fuse wire version, length & states. */
const FUSE_SENTINEL = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX";

const BOTH_FUSES = [FuseV1Options.EnableEmbeddedAsarIntegrityValidation, FuseV1Options.OnlyLoadAppFromAsar];

/** Builds the fuse wire found in the Electron binary, with the given fuses enabled & all others disabled. */
function fuseWire(enabled: FuseV1Options[] = BOTH_FUSES): Buffer {
    const wire = Array.from({ length: 9 }, (_, i) => (enabled.includes(i) ? FuseState.ENABLE : FuseState.DISABLE));
    return Buffer.concat([Buffer.from(FUSE_SENTINEL), Buffer.from([1, wire.length, ...wire])]);
}

type Hashes = Record<string, { algorithm: string; hash: string }>;

/**
 * How a platform lays out a packaged app, and embeds the fuses & asar integrity hashes in it.
 */
interface PlatformFixture {
    name: string;
    /** The platform electron-builder builds the app for. */
    platform: Platform;
    /** The path of the packaged app, relative to its output directory. */
    app: string;
    /** The directory holding the asar archives, as named in the integrity hashes. */
    resources: string;
    /** The directory the integrity hashes are relative to, relative to the output directory. */
    root: string;
    /**
     * Writes the fuses & integrity hashes into the app, omitting the hashes entirely if undefined.
     * @returns the exec to check the app with.
     */
    embed(appPath: string, fuseWire: Buffer, hashes: Hashes | undefined): Promise<Exec>;
}

const MAC: PlatformFixture = {
    name: "macOS",
    platform: Platform.MAC,
    app: "Element.app",
    resources: "Resources",
    root: path.join("Element.app", "Contents"),
    async embed(appPath, fuseWire, hashes) {
        const framework = path.join(appPath, "Contents", "Frameworks", "Electron Framework.framework");
        await fsp.mkdir(framework, { recursive: true });
        await fsp.writeFile(path.join(framework, "Electron Framework"), fuseWire);
        // Fakes plutil, which fails if Info.plist has no ElectronAsarIntegrity
        return vi.fn<Exec>(async () => {
            if (!hashes) throw new Error("Could not extract value");
            return JSON.stringify(hashes);
        });
    },
};

const WINDOWS: PlatformFixture = {
    name: "Windows",
    platform: Platform.WINDOWS,
    app: "Element.exe",
    resources: "resources",
    root: "",
    async embed(appPath, fuseWire, hashes) {
        const executable = NtExecutable.createEmpty();
        if (hashes) {
            // Written as electron-builder does, with Windows paths
            const list = Object.entries(hashes).map(([file, { algorithm, hash }]) => ({
                file: file.replaceAll("/", "\\"),
                alg: algorithm,
                value: hash,
            }));
            const resource = NtExecutableResource.from(executable);
            resource.entries.push({
                type: "INTEGRITY",
                id: "ELECTRONASAR",
                bin: new TextEncoder().encode(JSON.stringify(list)).buffer,
                lang: 1033,
                codepage: 1200,
            });
            resource.outputResource(executable);
        }
        await fsp.writeFile(appPath, Buffer.concat([Buffer.from(executable.generate()), fuseWire]));
        // Everything is read from the executable, no commands are needed
        return vi.fn<Exec>().mockRejectedValue(new Error("Unexpected command"));
    },
};

/** Builds the result of a build for the given platforms. */
function built(...platforms: Platform[]): Pick<BuildResult, "platformToTargets"> {
    return { platformToTargets: new Map(platforms.map((platform) => [platform, new Map()])) };
}

/** Marks an executable as signed, as signtool does, by appending a certificate table and pointing the header at it. */
function addCertificateTable(exe: Buffer): Buffer {
    // A WIN_CERTIFICATE header: its length, revision 2.0 and type PKCS_SIGNED_DATA, padded to 8 bytes
    const cert = Buffer.alloc(16);
    cert.writeUInt32LE(cert.length, 0);
    cert.writeUInt16LE(0x200, 4);
    cert.writeUInt16LE(2, 6);
    const signed = Buffer.concat([exe, cert]);
    const optionalHeader = signed.readUInt32LE(0x3c) + 4 + 20;
    const isPe32Plus = signed.readUInt16LE(optionalHeader) === 0x20b;
    // The certificate table is the fifth data directory entry, of 8 bytes each
    const certificateEntry = optionalHeader + (isPe32Plus ? 112 : 96) + 4 * 8;
    signed.writeUInt32LE(exe.length, certificateEntry);
    signed.writeUInt32LE(cert.length, certificateEntry + 4);
    return signed;
}

/** A signed Windows app, as the executable is signed by the time the build completes. */
const SIGNED_WINDOWS: PlatformFixture = {
    ...WINDOWS,
    name: "Windows (signed)",
    async embed(appPath, fuseWire, hashes) {
        const exec = await WINDOWS.embed(appPath, fuseWire, hashes);
        await fsp.writeFile(appPath, addCertificateTable(await fsp.readFile(appPath)));
        return exec;
    },
};

describe.each([MAC, WINDOWS, SIGNED_WINDOWS])("asar integrity on $name", (platform) => {
    let outDir: string;
    let appPath: string;
    let resourcesDir: string;

    /** The path of an archive as named in the integrity hashes. */
    const key = (name: string): string => `${platform.resources}/${name}`;

    /** Packs an asar archive containing a single file into the app's resources. */
    async function writeAsar(name: string, content: string): Promise<void> {
        const src = path.join(outDir, "src", name);
        await fsp.mkdir(src, { recursive: true });
        await fsp.writeFile(path.join(src, "index.js"), content);
        await createPackage(src, path.join(resourcesDir, name));
    }

    /** Computes the integrity hash electron-builder embeds for an archive in the app's resources. */
    function integrityOf(name: string): { algorithm: string; hash: string } {
        const { headerString } = getRawHeader(path.join(resourcesDir, name));
        return { algorithm: "SHA256", hash: createHash("sha256").update(headerString).digest("hex") };
    }

    /** The integrity hashes of the archives as packed, without any problems. */
    const validHashes = (): Hashes => ({
        [key("app.asar")]: integrityOf("app.asar"),
        [key("webapp.asar")]: integrityOf("webapp.asar"),
    });

    /**
     * Embeds the given fuses & hashes into the app.
     * @returns the exec to check the app with.
     */
    async function embed({
        fuses = BOTH_FUSES,
        hashes = validHashes(),
    }: { fuses?: FuseV1Options[]; hashes?: Hashes | null } = {}): Promise<Exec> {
        return platform.embed(appPath, fuseWire(fuses), hashes ?? undefined);
    }

    beforeEach(async () => {
        outDir = await fsp.mkdtemp(path.join(os.tmpdir(), "check-asar-integrity-"));
        appPath = path.join(outDir, platform.app);
        resourcesDir = path.join(outDir, platform.root, platform.resources);
        await fsp.mkdir(resourcesDir, { recursive: true });

        await writeAsar("app.asar", "console.log('main');");
        await writeAsar("webapp.asar", "console.log('webapp');");
    });

    afterEach(async () => {
        await fsp.rm(outDir, { recursive: true, force: true });
    });

    describe("checkAsarIntegrity", () => {
        it("passes an app validating all its archives", async () => {
            await expect(checkAsarIntegrity(appPath, await embed())).resolves.toEqual([]);
        });

        it("reports fuses which are not enabled", async () => {
            const exec = await embed({ fuses: [FuseV1Options.OnlyLoadAppFromAsar] });

            await expect(checkAsarIntegrity(appPath, exec)).resolves.toEqual([
                "Fuse EnableEmbeddedAsarIntegrityValidation is not enabled",
            ]);
        });

        it("reports archives with no integrity hash", async () => {
            const exec = await embed({ hashes: { [key("app.asar")]: integrityOf("app.asar") } });

            await expect(checkAsarIntegrity(appPath, exec)).resolves.toEqual([
                `${key("webapp.asar")} has no embedded integrity hash`,
            ]);
        });

        it("reports an app with no integrity hashes at all", async () => {
            const exec = await embed({ hashes: null });

            await expect(checkAsarIntegrity(appPath, exec)).resolves.toEqual([
                `${key("app.asar")} has no embedded integrity hash`,
                `${key("webapp.asar")} has no embedded integrity hash`,
            ]);
        });

        it("reports archives which were changed after their hash was embedded", async () => {
            const exec = await embed();
            await writeAsar("webapp.asar", "console.log('tampered');");

            const problems = await checkAsarIntegrity(appPath, exec);

            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(
                new RegExp(`^${key("webapp.asar")} header hash \\w+ does not match the embedded hash \\w+$`),
            );
        });

        it("reports unexpected integrity algorithms", async () => {
            const exec = await embed({
                hashes: {
                    [key("app.asar")]: integrityOf("app.asar"),
                    [key("webapp.asar")]: { ...integrityOf("webapp.asar"), algorithm: "MD5" },
                },
            });

            await expect(checkAsarIntegrity(appPath, exec)).resolves.toEqual([
                `${key("webapp.asar")} uses unexpected integrity algorithm MD5`,
            ]);
        });

        it("reports a missing webapp archive", async () => {
            const exec = await embed({ hashes: { [key("app.asar")]: integrityOf("app.asar") } });
            await fsp.rm(path.join(resourcesDir, "webapp.asar"));

            await expect(checkAsarIntegrity(appPath, exec)).resolves.toEqual([`${key("webapp.asar")} is missing`]);
        });
    });

    describe("assertAsarIntegrity", () => {
        /** The other platform supporting asar integrity, to build alongside this one. */
        const otherPlatform = platform.platform === Platform.MAC ? Platform.WINDOWS : Platform.MAC;

        it("passes apps validating all their archives", async () => {
            await expect(
                assertAsarIntegrity(built(platform.platform), [appPath], await embed()),
            ).resolves.toBeUndefined();
        });

        it("throws listing the problems of each app", async () => {
            const exec = await embed({ fuses: [FuseV1Options.OnlyLoadAppFromAsar] });

            await expect(assertAsarIntegrity(built(platform.platform), [appPath], exec)).rejects.toThrow(
                `Apps will not detect tampering with their asar archives:\n` +
                    `${appPath}: Fuse EnableEmbeddedAsarIntegrityValidation is not enabled`,
            );
        });

        it("skips apps which have since been removed", async () => {
            const removed = path.join(outDir, "removed", platform.app);

            await expect(
                assertAsarIntegrity(built(platform.platform), [removed, appPath], await embed()),
            ).resolves.toBeUndefined();
        });

        it("throws when none of the apps recorded for a platform built exist, as their paths must be wrong", async () => {
            const removed = path.join(outDir, "removed", platform.app);

            await expect(assertAsarIntegrity(built(platform.platform), [removed], await embed())).rejects.toThrow(
                `No ${platform.platform.buildConfigurationKey} app was found to check, from the paths recorded: ${removed}`,
            );
        });

        it("throws when no app was recorded for a platform built", async () => {
            await expect(assertAsarIntegrity(built(platform.platform), [], await embed())).rejects.toThrow(
                `No ${platform.platform.buildConfigurationKey} app was found to check, from the paths recorded: none`,
            );
        });

        it("requires an app for each platform built", async () => {
            await expect(
                assertAsarIntegrity(built(platform.platform, otherPlatform), [appPath], await embed()),
            ).rejects.toThrow(`No ${otherPlatform.buildConfigurationKey} app was found to check`);
        });

        it("does not count the app of another platform towards the platform built", async () => {
            await expect(assertAsarIntegrity(built(otherPlatform), [appPath], await embed())).rejects.toThrow(
                `No ${otherPlatform.buildConfigurationKey} app was found to check`,
            );
        });
    });
});

describe("assertAsarIntegrity", () => {
    it("passes a Linux build, as Electron does not validate asar integrity there", async () => {
        const exec = vi.fn<Exec>();

        await expect(assertAsarIntegrity(built(Platform.LINUX), [], exec)).resolves.toBeUndefined();
        expect(exec).not.toHaveBeenCalled();
    });
});

describe("checkAsarIntegrity on macOS", () => {
    let outDir: string;

    beforeEach(async () => {
        outDir = await fsp.mkdtemp(path.join(os.tmpdir(), "check-asar-integrity-"));
    });

    afterEach(async () => {
        await fsp.rm(outDir, { recursive: true, force: true });
    });

    it("reads the hashes from Info.plist", async () => {
        const appPath = path.join(outDir, MAC.app);
        await fsp.mkdir(path.join(outDir, MAC.root, MAC.resources), { recursive: true });
        const exec = await MAC.embed(appPath, fuseWire(), {});

        await checkAsarIntegrity(appPath, exec);

        expect(exec).toHaveBeenCalledWith("plutil", [
            "-extract",
            "ElectronAsarIntegrity",
            "json",
            "-o",
            "-",
            path.join(appPath, "Contents", "Info.plist"),
        ]);
    });
});

describe("getPackagedAppPath", () => {
    const context = (electronPlatformName: string): AfterPackContext =>
        ({
            appOutDir: "/build/dist/out",
            electronPlatformName,
            packager: { appInfo: { productFilename: "Element Nightly" } },
        }) as unknown as AfterPackContext;

    it("returns the app bundle packed for macOS", () => {
        expect(getPackagedAppPath(context("darwin"))).toEqual(path.join("/build/dist/out", "Element Nightly.app"));
    });

    it("returns the executable packed for Windows", () => {
        expect(getPackagedAppPath(context("win32"))).toEqual(path.join("/build/dist/out", "Element Nightly.exe"));
    });

    it("ignores apps packed for Linux, where Electron does not validate asar integrity", () => {
        expect(getPackagedAppPath(context("linux"))).toBeUndefined();
    });
});
