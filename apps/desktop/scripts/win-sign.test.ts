/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import * as fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WindowsSignToolManager, type WinPackager } from "app-builder-lib";

import { assertWindowsSigned, getAuthenticodeSignature, getSignToolManager } from "./win-sign.ts";
import type { Exec } from "./exec.ts";

const OUR_THUMBPRINT = "ABCDEF0123456789";
const MICROSOFT_THUMBPRINT = "0123456789ABCDEF";
const ENV = {
    ED_SIGNTOOL_SUBJECT_NAME: "Element Creations Ltd.",
    ED_SIGNTOOL_THUMBPRINT: OUR_THUMBPRINT.toLowerCase(),
};

describe("getAuthenticodeSignature", () => {
    it("should return the status and upper-case thumbprint of a signed file", async () => {
        const exec = vi.fn<Exec>().mockResolvedValue("Valid abcdef0123456789\r\n");

        await expect(getAuthenticodeSignature("C:\\app\\ffmpeg.dll", exec)).resolves.toEqual({
            status: "Valid",
            thumbprint: OUR_THUMBPRINT,
        });
        expect(exec).toHaveBeenCalledWith(
            "powershell",
            expect.any(Array),
            expect.objectContaining({ ED_SIGN_FILE: "C:\\app\\ffmpeg.dll" }),
        );
    });

    it("should return no thumbprint for an unsigned file", async () => {
        const exec = vi.fn<Exec>().mockResolvedValue("NotSigned \r\n");

        await expect(getAuthenticodeSignature("ffmpeg.dll", exec)).resolves.toEqual({
            status: "NotSigned",
            thumbprint: undefined,
        });
    });
});

describe("getSignToolManager", () => {
    /** Builds a packager whose signing manager is the given object. */
    const packager = (manager: object): WinPackager =>
        ({ signingManager: { value: Promise.resolve(manager) } }) as unknown as WinPackager;

    it("returns the signtool signing manager", async () => {
        const manager = Object.create(WindowsSignToolManager.prototype);

        await expect(getSignToolManager(packager(manager))).resolves.toBe(manager);
    });

    it("throws if files are signed some other way", async () => {
        await expect(getSignToolManager(packager({}))).rejects.toThrow(
            "Expected Windows files to be signed with signtool",
        );
    });
});

describe("assertWindowsSigned", () => {
    let outDir: string;
    let appExe: string;
    let installer: string;
    let msi: string;
    /** The `Get-AuthenticodeSignature` output for each file, files not listed are signed by us. */
    let signatures: Map<string, string>;

    /** Fakes `Get-AuthenticodeSignature`, which is passed the file to check in the environment. */
    const exec = vi.fn<Exec>(async (_file, _args, env) => {
        const file = env!.ED_SIGN_FILE!;
        return `${signatures.get(file) ?? `Valid ${OUR_THUMBPRINT}`}\r\n`;
    });

    /** The files whose signatures were checked. */
    const checkedFiles = (): string[] => exec.mock.calls.map(([, , env]) => env!.ED_SIGN_FILE!).sort();

    /** Creates an empty file, along with its directory. */
    async function touch(...segments: string[]): Promise<string> {
        const file = path.join(outDir, ...segments);
        await fsp.mkdir(path.dirname(file), { recursive: true });
        await fsp.writeFile(file, "");
        return file;
    }

    beforeEach(async () => {
        outDir = await fsp.mkdtemp(path.join(os.tmpdir(), "win-sign-"));
        signatures = new Map();

        appExe = await touch("win-unpacked", "Element.exe");
        await touch("win-unpacked", "ffmpeg.dll");
        await touch("win-unpacked", "resources", "app.asar.unpacked", "node_modules", "seshat", "index.node");
        await touch("win-unpacked", "resources", "app.asar");
        installer = await touch("squirrel-windows", "Element Setup 1.12.0.exe");
        msi = await touch("Element 1.12.0.msi");
    });

    afterEach(async () => {
        vi.resetAllMocks();
        await fsp.rm(outDir, { recursive: true, force: true });
    });

    /** The artifacts of a Squirrel & MSI build. */
    const artifacts = (): string[] => [
        installer,
        path.join(outDir, "squirrel-windows", "element-desktop-1.12.0-full.nupkg"),
        msi,
    ];

    it("passes a build signed by us", async () => {
        await expect(assertWindowsSigned([appExe], artifacts(), { env: ENV, exec })).resolves.toBeUndefined();

        expect(checkedFiles()).toEqual(
            [
                appExe,
                installer,
                msi,
                path.join(outDir, "win-unpacked", "ffmpeg.dll"),
                path.join(
                    outDir,
                    "win-unpacked",
                    "resources",
                    "app.asar.unpacked",
                    "node_modules",
                    "seshat",
                    "index.node",
                ),
            ].sort(),
        );
    });

    it("passes files already signed by their vendor", async () => {
        const dll = await touch("win-unpacked", "d3dcompiler_47.dll");
        signatures.set(dll, `Valid ${MICROSOFT_THUMBPRINT}`);

        await expect(assertWindowsSigned([appExe], artifacts(), { env: ENV, exec })).resolves.toBeUndefined();
        expect(checkedFiles()).toContain(dll);
    });

    it("throws listing files without a valid signature", async () => {
        const dll = path.join(outDir, "win-unpacked", "ffmpeg.dll");
        signatures.set(dll, "NotSigned ");
        signatures.set(msi, `HashMismatch ${OUR_THUMBPRINT}`);

        await expect(assertWindowsSigned([appExe], artifacts(), { env: ENV, exec })).rejects.toThrow(
            `Windows build is not signed correctly:\n` +
                `${msi}: signature status is HashMismatch\n` +
                `${dll}: signature status is NotSigned`,
        );
    });

    it.each([
        ["the app executable", () => appExe],
        ["an installer", () => installer],
    ])("throws if %s is signed by another certificate", async (_name, file) => {
        signatures.set(file(), `Valid ${MICROSOFT_THUMBPRINT}`);

        await expect(assertWindowsSigned([appExe], artifacts(), { env: ENV, exec })).rejects.toThrow(
            `${file()}: signed by certificate ${MICROSOFT_THUMBPRINT}, expected ${OUR_THUMBPRINT}`,
        );
    });

    it("ignores apps packaged for other platforms", async () => {
        await expect(
            assertWindowsSigned([path.join(outDir, "mac-universal", "Element.app")], [], { env: ENV, exec }),
        ).resolves.toBeUndefined();
        expect(exec).not.toHaveBeenCalled();
    });

    it.each([
        ["no signing is configured", {}],
        ["only the subject name is configured", { ED_SIGNTOOL_SUBJECT_NAME: "Element Creations Ltd." }],
        ["only the thumbprint is configured", { ED_SIGNTOOL_THUMBPRINT: OUR_THUMBPRINT }],
    ])("does nothing when %s", async (_name, env) => {
        await expect(assertWindowsSigned([appExe], artifacts(), { env, exec })).resolves.toBeUndefined();
        expect(exec).not.toHaveBeenCalled();
    });
});
