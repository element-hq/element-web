/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import * as fsp from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ArtifactCreated, MacPackager, Platform } from "electron-builder";

import { notariseDmg } from "./notarise-dmg.ts";
import type { Exec } from "./exec.ts";

const DMG = "/dist/Element-1.12.0-universal.dmg";
const TEAM_REQUIREMENT = '=anchor apple generic and certificate leaf[subject.OU] = "TEAMID"';

describe("notariseDmg", () => {
    const notarizeIfProvided = vi.fn<(appPath: string) => Promise<void>>();
    let mountPoint: string | undefined;
    /** The apps found in the mounted DMG. */
    let appsInDmg: string[];

    /** Fakes the commands run to verify the DMG, mounting it as a directory holding `appsInDmg`. */
    const exec = vi.fn<Exec>(async (file, args) => {
        if (file === "hdiutil" && args[0] === "attach") {
            mountPoint = args[args.indexOf("-mountpoint") + 1];
            for (const app of appsInDmg) await fsp.mkdir(path.join(mountPoint, app));
        }
        return "";
    });

    /**
     * Builds the event for an artifact built for a platform, by a `MacPackager` unless specified otherwise.
     * Only the fields used are set, without running the packager's constructor, which needs a whole build.
     */
    const event = (
        file: string,
        platform = Platform.MAC,
        macPackager = platform === Platform.MAC,
    ): Pick<ArtifactCreated, "file" | "packager"> => {
        const packager: object = macPackager ? Object.create(MacPackager.prototype) : {};
        Object.assign(packager, { platform, helper: { notarizeIfProvided } });
        return { file, packager: packager as unknown as ArtifactCreated["packager"] };
    };

    /** The commands run, with the temporary mount point replaced by `<mount>`. */
    const commands = (): string[][] =>
        exec.mock.calls.map(([file, args]) => [file, ...args.map((arg) => arg.replace(mountPoint!, "<mount>"))]);

    beforeEach(() => {
        appsInDmg = ["Element.app"];
        mountPoint = undefined;
        // Clear any credentials from the environment running the tests
        for (const name of [
            "APPLE_ID",
            "APPLE_APP_SPECIFIC_PASSWORD",
            "APPLE_TEAM_ID",
            "APPLE_API_KEY",
            "APPLE_API_KEY_ID",
            "APPLE_API_ISSUER",
            "APPLE_KEYCHAIN",
            "APPLE_KEYCHAIN_PROFILE",
            "CSC_LINK",
        ]) {
            vi.stubEnv(name, undefined);
        }
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        // Restores the default implementation of exec too
        vi.resetAllMocks();
    });

    describe("with Apple ID credentials", () => {
        beforeEach(() => {
            vi.stubEnv("APPLE_ID", "releases@example.com");
            vi.stubEnv("APPLE_APP_SPECIFIC_PASSWORD", "password");
            vi.stubEnv("APPLE_TEAM_ID", "TEAMID");
        });

        it("notarises the DMG, then verifies it & the app inside it were signed by the team", async () => {
            await notariseDmg(event(DMG), exec);

            expect(notarizeIfProvided).toHaveBeenCalledWith(DMG);
            expect(notarizeIfProvided.mock.invocationCallOrder[0]).toBeLessThan(exec.mock.invocationCallOrder[0]);
            expect(commands()).toEqual([
                ["codesign", "--verify", "--strict", "--verbose=2", "-R", TEAM_REQUIREMENT, DMG],
                ["xcrun", "stapler", "validate", DMG],
                ["spctl", "--assess", "--type", "open", "--context", "context:primary-signature", "--verbose=2", DMG],
                ["hdiutil", "attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", "<mount>", DMG],
                [
                    "codesign",
                    "--verify",
                    "--strict",
                    "--verbose=2",
                    "--deep",
                    "-R",
                    TEAM_REQUIREMENT,
                    path.join("<mount>", "Element.app"),
                ],
                ["spctl", "--assess", "--type", "execute", "--verbose=2", path.join("<mount>", "Element.app")],
                ["hdiutil", "detach", "<mount>"],
            ]);
            await expect(fsp.access(mountPoint!)).rejects.toThrow("ENOENT");
        });

        it("fails if the DMG does not pass a check", async () => {
            exec.mockRejectedValueOnce(new Error("Command failed: codesign\nno usable signature"));

            await expect(notariseDmg(event(DMG), exec)).rejects.toThrow("no usable signature");
        });

        it("detaches the DMG if the app does not pass a check", async () => {
            exec.mockImplementation(async (file, args) => {
                if (file === "hdiutil" && args[0] === "attach") {
                    mountPoint = args[args.indexOf("-mountpoint") + 1];
                    await fsp.mkdir(path.join(mountPoint, "Element.app"));
                }
                if (file === "spctl" && args.includes("execute")) throw new Error("rejected");
                return "";
            });

            await expect(notariseDmg(event(DMG), exec)).rejects.toThrow("rejected");
            expect(commands().at(-1)).toEqual(["hdiutil", "detach", "<mount>"]);
            await expect(fsp.access(mountPoint!)).rejects.toThrow("ENOENT");
        });

        it("fails unless the DMG holds exactly one app", async () => {
            appsInDmg = [];

            await expect(notariseDmg(event(DMG), exec)).rejects.toThrow(`Expected exactly one app in ${DMG}, found 0`);
            expect(commands().at(-1)).toEqual(["hdiutil", "detach", "<mount>"]);
        });

        it("ignores other macOS artifacts", async () => {
            await notariseDmg(event("/dist/Element-1.12.0-universal-mac.zip"), exec);

            expect(notarizeIfProvided).not.toHaveBeenCalled();
            expect(exec).not.toHaveBeenCalled();
        });

        it("ignores artifacts for other platforms", async () => {
            await notariseDmg(event("/dist/Element-1.12.0.dmg", Platform.LINUX), exec);

            expect(notarizeIfProvided).not.toHaveBeenCalled();
            expect(exec).not.toHaveBeenCalled();
        });
    });

    it("verifies without a team requirement when notarising with an API key", async () => {
        vi.stubEnv("APPLE_API_KEY", "/keys/AuthKey.p8");
        vi.stubEnv("APPLE_API_KEY_ID", "KEYID");
        vi.stubEnv("APPLE_API_ISSUER", "issuer");

        await notariseDmg(event(DMG), exec);

        expect(notarizeIfProvided).toHaveBeenCalledWith(DMG);
        expect(commands()[0]).toEqual(["codesign", "--verify", "--strict", "--verbose=2", DMG]);
    });

    it("skips notarisation without credentials, e.g. for unsigned builds", async () => {
        await notariseDmg(event(DMG), exec);

        expect(notarizeIfProvided).not.toHaveBeenCalled();
        expect(exec).not.toHaveBeenCalled();
    });

    it("fails without credentials when signing with a certificate", async () => {
        vi.stubEnv("CSC_LINK", "/certs/developer-id.p12");

        await expect(notariseDmg(event(DMG), exec)).rejects.toThrow(
            "CSC_LINK is set to sign the build, but no notarisation credentials are",
        );
        expect(notarizeIfProvided).not.toHaveBeenCalled();
    });

    it("fails on incomplete credentials", async () => {
        vi.stubEnv("APPLE_ID", "releases@example.com");

        await expect(notariseDmg(event(DMG), exec)).rejects.toThrow(
            "APPLE_APP_SPECIFIC_PASSWORD env var needs to be set",
        );
        expect(notarizeIfProvided).not.toHaveBeenCalled();
    });
});
