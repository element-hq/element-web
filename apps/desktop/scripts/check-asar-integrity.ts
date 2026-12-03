/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createHash } from "node:crypto";
import * as fsp from "node:fs/promises";
import path from "node:path";
import { getRawHeader } from "@electron/asar";
import { type AfterPackContext, type BuildResult, log, Platform } from "electron-builder";
import { FuseState, FuseV1Options, getCurrentFuseWire } from "@electron/fuses";
import { NtExecutable, NtExecutableResource } from "resedit";

import { defaultExec, type Exec } from "./exec.ts";

/**
 * The asar archives every build must ship, by file name.
 */
const REQUIRED_ASARS = ["app.asar", "webapp.asar"];

/**
 * The fuses which make Electron validate the asar archives, and refuse to load the app from anywhere else.
 */
const REQUIRED_FUSES = [FuseV1Options.EnableEmbeddedAsarIntegrityValidation, FuseV1Options.OnlyLoadAppFromAsar];

/**
 * The hash of an asar archive's header embedded in the app.
 */
interface AsarIntegrity {
    algorithm: string;
    hash: string;
}

/**
 * The asar header hashes embedded in a packaged app, and where its archives are.
 */
interface EmbeddedIntegrity {
    /** The directory the paths of the archives are relative to. */
    root: string;
    /** The directory holding the archives, relative to `root`, using forward slashes. */
    resources: string;
    /** The hashes, keyed by the path of the archive relative to `root`, using forward slashes. */
    hashes: Record<string, AsarIntegrity>;
}

/**
 * Reads the `ElectronAsarIntegrity` dictionary from a macOS app's `Info.plist`.
 */
async function readMacIntegrity(appPath: string, exec: Exec): Promise<EmbeddedIntegrity> {
    const infoPlist = path.join(appPath, "Contents", "Info.plist");
    let hashes: Record<string, AsarIntegrity> = {};
    try {
        hashes = JSON.parse(await exec("plutil", ["-extract", "ElectronAsarIntegrity", "json", "-o", "-", infoPlist]));
    } catch (e) {
        // plutil fails if there is no ElectronAsarIntegrity, every archive is then reported as having no hash
        log.warn({ file: log.filePath(infoPlist), error: String(e) }, "failed to read ElectronAsarIntegrity");
    }
    return { root: path.join(appPath, "Contents"), resources: "Resources", hashes };
}

/**
 * Reads the `INTEGRITY/ELECTRONASAR` resource from a Windows app's executable.
 */
async function readWindowsIntegrity(exePath: string): Promise<EmbeddedIntegrity> {
    const executable = NtExecutable.from(await fsp.readFile(exePath), { ignoreCert: true });
    const entry = NtExecutableResource.from(executable).entries.find(
        ({ type, id }) => type === "INTEGRITY" && id === "ELECTRONASAR",
    );

    const hashes: Record<string, AsarIntegrity> = {};
    if (entry) {
        const list: { file: string; alg: string; value: string }[] = JSON.parse(Buffer.from(entry.bin).toString());
        for (const { file, alg, value } of list) {
            hashes[file.replaceAll("\\", "/")] = { algorithm: alg, hash: value };
        }
    }
    return { root: path.dirname(exePath), resources: "resources", hashes };
}

/**
 * Checks that a packaged app will detect its JS & WASM being tampered with at runtime:
 * - the fuses making Electron validate asar archives, and only load the app from one, are enabled.
 * - every asar archive in the app's resources, including the webapp, has the hash of its header embedded in the app,
 *   and that hash is correct. Each header holds the hashes of the files in the archive, so this covers their contents.
 *
 * The hashes are embedded in `Info.plist` on macOS and in the executable on Windows, both covered by the code signature,
 * so with these in place modifying any archive stops the app launching. Electron does not support this on Linux.
 * @param appPath the path to the `.app` bundle on macOS, or the `.exe` on Windows.
 * @param exec runs external commands, overridable for tests.
 * @returns the problems found, empty if the app is fine.
 */
export async function checkAsarIntegrity(appPath: string, exec: Exec = defaultExec): Promise<string[]> {
    const problems: string[] = [];

    const fuses = await getCurrentFuseWire(appPath);
    for (const fuse of REQUIRED_FUSES) {
        if (fuses[fuse] !== FuseState.ENABLE) {
            problems.push(`Fuse ${FuseV1Options[fuse]} is not enabled`);
        }
    }

    const integrity = appPath.endsWith(".exe")
        ? await readWindowsIntegrity(appPath)
        : await readMacIntegrity(appPath, exec);
    const resources = await fsp.readdir(path.join(integrity.root, integrity.resources));
    const asars = resources.filter((file) => file.endsWith(".asar")).map((file) => `${integrity.resources}/${file}`);

    for (const asar of REQUIRED_ASARS.map((file) => `${integrity.resources}/${file}`)) {
        if (!asars.includes(asar)) problems.push(`${asar} is missing`);
    }

    for (const asar of asars) {
        const entry = integrity.hashes[asar];
        if (!entry) {
            problems.push(`${asar} has no embedded integrity hash`);
            continue;
        }
        if (entry.algorithm.toUpperCase() !== "SHA256") {
            problems.push(`${asar} uses unexpected integrity algorithm ${entry.algorithm}`);
            continue;
        }
        const { headerString } = getRawHeader(path.join(integrity.root, asar));
        const hash = createHash("sha256").update(headerString).digest("hex");
        if (entry.hash !== hash) {
            problems.push(`${asar} header hash ${hash} does not match the embedded hash ${entry.hash}`);
        }
    }

    return problems;
}

/**
 * Gets the path of the app packed in an afterPack hook, to check with {@link assertAsarIntegrity} once the build is
 * complete. The checks cannot run in afterPack itself as electron-builder flips the fuses afterwards.
 * @param context the context of the packaged app.
 * @returns the path to the `.app` bundle on macOS or the `.exe` on Windows, or undefined on Linux, where Electron does
 *     not support asar integrity validation.
 */
export function getPackagedAppPath(
    context: Pick<AfterPackContext, "appOutDir" | "electronPlatformName" | "packager">,
): string | undefined {
    const { productFilename } = context.packager.appInfo;
    switch (context.electronPlatformName) {
        case "darwin":
            return path.join(context.appOutDir, `${productFilename}.app`);
        case "win32":
            return path.join(context.appOutDir, `${productFilename}.exe`);
        default:
            return undefined;
    }
}

/**
 * The platforms on which Electron validates asar integrity, so whose builds must have an app to check.
 */
const INTEGRITY_PLATFORMS = [Platform.MAC, Platform.WINDOWS];

/**
 * Gets the platform of a path from {@link getPackagedAppPath}.
 */
function getPlatformOfApp(appPath: string): Platform {
    return appPath.endsWith(".exe") ? Platform.WINDOWS : Platform.MAC;
}

/**
 * Asserts that the apps built for each platform supporting asar integrity pass {@link checkAsarIntegrity}, throwing an
 * error listing the problems if not.
 * Apps which no longer exist are skipped, as for a universal macOS build the per-architecture apps are removed once
 * merged, but each macOS or Windows build must leave at least one app to check, or its paths were not recorded
 * correctly and nothing was checked.
 * @param buildResult the result of the build, giving the platforms built.
 * @param appPaths the paths to the `.app` bundles on macOS, or the `.exe` files on Windows.
 * @param exec runs external commands, overridable for tests.
 */
export async function assertAsarIntegrity(
    buildResult: Pick<BuildResult, "platformToTargets">,
    appPaths: Iterable<string>,
    exec: Exec = defaultExec,
): Promise<void> {
    const paths = [...appPaths];
    const problems: string[] = [];
    const checkedPlatforms = new Set<Platform>();
    for (const appPath of paths) {
        try {
            await fsp.access(appPath);
        } catch {
            continue;
        }
        checkedPlatforms.add(getPlatformOfApp(appPath));
        const appProblems = await checkAsarIntegrity(appPath, exec);
        if (appProblems.length === 0) log.info({ app: log.filePath(appPath) }, "asar integrity validation is in place");
        problems.push(...appProblems.map((problem) => `${appPath}: ${problem}`));
    }

    for (const platform of INTEGRITY_PLATFORMS) {
        if (!buildResult.platformToTargets.has(platform) || checkedPlatforms.has(platform)) continue;
        const recorded = paths.filter((appPath) => getPlatformOfApp(appPath) === platform);
        problems.push(
            `No ${platform.buildConfigurationKey} app was found to check, from the paths recorded: ` +
                (recorded.length > 0 ? recorded.join(", ") : "none"),
        );
    }

    if (problems.length > 0) {
        throw new Error(`Apps will not detect tampering with their asar archives:\n${problems.join("\n")}`);
    }
}
