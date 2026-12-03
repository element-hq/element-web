/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import * as fsp from "node:fs/promises";
import path from "node:path";
import { log } from "electron-builder";
import { WindowsSignToolManager, type WinPackager } from "app-builder-lib";

import { defaultExec, type Exec } from "./exec.ts";

/**
 * The Authenticode signature of a file, as seen by Windows.
 */
export interface AuthenticodeSignature {
    /** The signature status, e.g. `Valid`, `NotSigned` or `UnknownError` for an untrusted certificate. */
    status: string;
    /** Upper-case thumbprint of the signing certificate, if the file is signed. */
    thumbprint?: string;
}

/**
 * Checks the Authenticode signature of a file using PowerShell's `Get-AuthenticodeSignature`. Windows only.
 * @param file the path of the file to check.
 * @param exec runs external commands, overridable for tests.
 */
export async function getAuthenticodeSignature(file: string, exec: Exec = defaultExec): Promise<AuthenticodeSignature> {
    // Pass the path via the environment to avoid having to quote it for PowerShell
    const stdout = await exec(
        "powershell",
        [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "$s = Get-AuthenticodeSignature -LiteralPath $env:ED_SIGN_FILE; " +
                'Write-Output "$($s.Status) $($s.SignerCertificate.Thumbprint)"',
        ],
        { ...process.env, ED_SIGN_FILE: file },
    );
    const [status, thumbprint] = stdout.trim().split(/\s+/);
    return { status, thumbprint: thumbprint?.toUpperCase() || undefined };
}

/**
 * Gets the packager's signtool signing manager, which our custom signing delegates to.
 * @param packager the Windows packager.
 * @returns the signing manager.
 */
export async function getSignToolManager(packager: WinPackager): Promise<WindowsSignToolManager> {
    const manager = await packager.signingManager.value;
    if (!(manager instanceof WindowsSignToolManager))
        throw new Error("Expected Windows files to be signed with signtool");
    return manager;
}

/**
 * The extensions of the files in a packaged app which must be signed, matching `win.signExts`.
 */
const SIGNED_EXTS = [".exe", ".dll", ".node"];

/**
 * The extensions of the installers we build, which must be signed by us.
 */
const INSTALLER_EXTS = [".exe", ".msi"];

/**
 * Options for {@link assertWindowsSigned}.
 */
interface AssertWindowsSignedOptions {
    /** The environment to read the signing configuration from, defaults to `process.env`. */
    env?: NodeJS.ProcessEnv;
    /** Runs external commands, overridable for tests. */
    exec?: Exec;
}

/**
 * Recursively lists the files which must be signed in a packaged Windows app.
 */
async function findSignedFiles(appOutDir: string): Promise<string[]> {
    const entries = await fsp.readdir(appOutDir, { recursive: true, withFileTypes: true });
    return entries
        .filter((entry) => entry.isFile() && SIGNED_EXTS.includes(path.extname(entry.name).toLowerCase()))
        .map((entry) => path.join(entry.parentPath, entry.name));
}

/**
 * Asserts that a signed Windows build is signed as Windows will see it once installed:
 * - every executable, DLL & native module in the packaged apps has a valid signature. Some, such as Microsoft's
 *   DirectX DLLs bundled with Electron, are already signed by their vendor so are left as they are.
 * - the apps' own executables & the installers are signed by our certificate.
 *
 * Does nothing unless signing is configured by `ED_SIGNTOOL_SUBJECT_NAME` & `ED_SIGNTOOL_THUMBPRINT`.
 * Must run after all artifacts are built, as the installers are signed as they are built. Windows only.
 * @param appExecutables the executables of the packaged apps, any other paths, e.g. macOS apps, are ignored.
 * @param artifactPaths the artifacts built, any which are not installers are ignored.
 * @param options optional overrides.
 */
export async function assertWindowsSigned(
    appExecutables: Iterable<string>,
    artifactPaths: string[],
    { env = process.env, exec = defaultExec }: AssertWindowsSignedOptions = {},
): Promise<void> {
    if (!env.ED_SIGNTOOL_SUBJECT_NAME || !env.ED_SIGNTOOL_THUMBPRINT) return;
    const thumbprint = env.ED_SIGNTOOL_THUMBPRINT.toUpperCase();

    const appExes = [...appExecutables].filter((file) => path.extname(file).toLowerCase() === ".exe");
    const installers = artifactPaths.filter((file) => INSTALLER_EXTS.includes(path.extname(file).toLowerCase()));
    const ours = new Set([...appExes, ...installers]);
    // Nothing was built for Windows
    if (ours.size === 0) return;

    const files = new Set(ours);
    for (const appExe of appExes) {
        for (const file of await findSignedFiles(path.dirname(appExe))) files.add(file);
    }

    const problems: string[] = [];
    for (const file of files) {
        const signature = await getAuthenticodeSignature(file, exec);
        if (signature.status !== "Valid") {
            problems.push(`${file}: signature status is ${signature.status}`);
        } else if (ours.has(file) && signature.thumbprint !== thumbprint) {
            problems.push(`${file}: signed by certificate ${signature.thumbprint}, expected ${thumbprint}`);
        }
    }
    if (problems.length > 0) {
        throw new Error(`Windows build is not signed correctly:\n${problems.join("\n")}`);
    }
    log.info({ files: files.size }, "verified Windows signatures");
}
