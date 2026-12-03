/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import * as fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { type ArtifactCreated, log, MacPackager, Platform } from "electron-builder";
import { MacTargetHelper } from "app-builder-lib/out/mac/MacTargetHelper.js";

import { defaultExec, type Exec } from "./exec.ts";

/**
 * Builds the arguments for `codesign --verify`, requiring the signature to come from the given team if known.
 */
function codesignVerifyArgs(file: string, teamId: string | undefined, ...extra: string[]): string[] {
    const args = ["--verify", "--strict", "--verbose=2", ...extra];
    if (teamId) args.push("-R", `=anchor apple generic and certificate leaf[subject.OU] = "${teamId}"`);
    return [...args, file];
}

/**
 * Checks the app inside a DMG is validly signed, by our team if known, and is accepted by Gatekeeper.
 * Throws if any check fails.
 */
async function verifyAppInDmg(dmgPath: string, teamId: string | undefined, exec: Exec): Promise<void> {
    const mountPoint = await fsp.mkdtemp(path.join(os.tmpdir(), "notarise-dmg-"));
    try {
        await exec("hdiutil", ["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mountPoint, dmgPath]);
        try {
            const apps = (await fsp.readdir(mountPoint)).filter((file) => file.endsWith(".app"));
            if (apps.length !== 1) throw new Error(`Expected exactly one app in ${dmgPath}, found ${apps.length}`);
            const appPath = path.join(mountPoint, apps[0]);

            await exec("codesign", codesignVerifyArgs(appPath, teamId, "--deep"));
            await exec("spctl", ["--assess", "--type", "execute", "--verbose=2", appPath]);
        } finally {
            await exec("hdiutil", ["detach", mountPoint]);
        }
    } finally {
        await fsp.rm(mountPoint, { recursive: true, force: true });
    }
}

/**
 * Checks a notarised DMG is validly signed, by our team if known, has its notarisation ticket stapled & is accepted by
 * Gatekeeper, as is the app inside it. Throws if any check fails.
 * @param dmgPath the path to the DMG.
 * @param teamId the Apple team the DMG & app must be signed by, if known.
 * @param exec runs external commands, overridable for tests.
 */
async function verifyDmg(dmgPath: string, teamId: string | undefined, exec: Exec): Promise<void> {
    await exec("codesign", codesignVerifyArgs(dmgPath, teamId));
    await exec("xcrun", ["stapler", "validate", dmgPath]);
    await exec("spctl", [
        "--assess",
        "--type",
        "open",
        "--context",
        "context:primary-signature",
        "--verbose=2",
        dmgPath,
    ]);
    await verifyAppInDmg(dmgPath, teamId, exec);
}

/**
 * Notarises & staples a DMG, as electron-builder only notarises the app inside it, then checks the DMG & the app
 * inside it are signed, notarised & accepted by Gatekeeper, as they will be when a user downloads them.
 * Uses the same credentials electron-builder notarises the app with, doing nothing if none are configured, e.g. for
 * unsigned builds, unless a signing certificate is given by `CSC_LINK`, as in signed CI builds. Other artifacts are
 * ignored.
 * Must run from the artifactBuildCompleted hook, which dmg-builder emits after signing the DMG.
 * @param event the artifact which was built.
 * @param exec runs external commands, overridable for tests.
 */
export async function notariseDmg(
    event: Pick<ArtifactCreated, "file" | "packager">,
    exec: Exec = defaultExec,
): Promise<void> {
    if (event.packager.platform !== Platform.MAC || !event.file.endsWith(".dmg")) return;
    const options = MacTargetHelper.getNotarizeOptions(event.file);
    if (!options) {
        // A signing certificate without notarisation credentials would ship a DMG Gatekeeper rejects
        if (process.env.CSC_LINK)
            throw new Error("CSC_LINK is set to sign the build, but no notarisation credentials are");
        return;
    }

    if (!(event.packager instanceof MacPackager)) throw new Error("Expected the DMG to be built by a MacPackager");
    await event.packager.helper.notarizeIfProvided(event.file);
    // Only the Apple ID credentials carry the team, API keys & keychain profiles do not
    const teamId = "teamId" in options ? options.teamId : undefined;
    await verifyDmg(event.file, teamId, exec);
    log.info({ file: log.filePath(event.file) }, "DMG & app are signed, notarised & accepted by Gatekeeper");
}
