/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { argv, stderr, stdout } from "node:process";

import { APP_GROUP, findInvalidVersionPlans, listAppPlansAt } from "./versionPlans.ts";

const USAGE = `Usage: node packages/release-tools/src/cli.ts <command>

Commands:
  check               Check that each version plan in the working tree names exactly one project or release group
  released <ref>      List the version plans for Element Web & Desktop that are in <ref>, e.g. a release tag
  draft [notes-file]  Print the tag for the next release candidate of Element Web & Desktop, e.g. v1.12.38-rc.0,
                      then the release notes generated from their version plans in the working tree.
                      With notes-file, the notes are written there instead.`;

/** The workspace this script belongs to. */
const WORKSPACE_ROOT = path.resolve(import.meta.dirname, "../../..");

/** The next release of Element Web & Desktop. */
export interface DraftRelease {
    /** The tag for the next release candidate, e.g. `v1.12.38-rc.0`. */
    tag: string;
    /** The release notes, as Markdown. Empty if there are no version plans. */
    notes: string;
}

/**
 * Work out the next release candidate of Element Web & Desktop and its release notes, using nx release without
 * letting it change anything. The notes cover every version plan for the apps in the working tree.
 *
 * @param root - the workspace root, which must also be the workspace nx finds from the current directory.
 * @throws if a version plan is invalid.
 */
export async function draftRelease(root = WORKSPACE_ROOT): Promise<DraftRelease> {
    // The pull request check enforces this too, but plans can also be pushed straight to staging
    const problems = findInvalidVersionPlans(root);
    if (problems.length) throw new Error(problems.join("\n"));

    // Loaded here so that the other commands work with only this package's own dependencies installed
    const { ReleaseClient } = await import("nx/release");
    const { ReleaseNotesRenderer } = await import("./ReleaseNotesRenderer.ts");

    type ReleaseConfig = ConstructorParameters<typeof ReleaseClient>[0];
    type GroupConfig = NonNullable<ReleaseConfig["groups"]>[string];
    // This is merged into the group's configuration in nx.json, which is where it gets its projects
    const appsGroup: Omit<GroupConfig, "projects"> = {
        // Our tags are vX.Y.Z. Look at every tag, as the release branches don't contain each other's.
        releaseTag: { pattern: "v{version}", checkAllBranchesWhen: true },
        version: { currentVersionResolver: "git-tag" },
        // We only want the notes back: the release workflows write CHANGELOG.md and publish the GitHub release.
        // nx only makes a changelog for the whole workspace while it has a single release group, so ask for
        // the group's own, which it makes per project; the renderer gives each all of the group's changes.
        changelog: { file: false, createRelease: false, renderer: ReleaseNotesRenderer },
    };
    const client = new ReleaseClient({
        groups: { [APP_GROUP]: appsGroup as GroupConfig },
        changelog: { workspaceChangelog: false },
    });
    // Other release groups have their own plans, versions and tags
    const onlyTheApps = { groups: [APP_GROUP], dryRun: true, gitCommit: false, gitTag: false, stageChanges: false };

    // A prerelease bump gives the patch after the latest final release, or the next -rc.N of a cycle under way.
    // Passing it explicitly also stops the version plans from deciding the version.
    const { projectsVersionData } = await client.releaseVersion({
        specifier: "prerelease",
        preid: "rc",
        ...onlyTheApps,
    });
    // The apps share a version, so either will do
    const version = projectsVersionData["element-web"]?.newVersion;
    if (!version) throw new Error("nx could not work out the next version");

    const { projectChangelogs } = await client.releaseChangelog({
        version,
        // Plans are removed from develop by the release workflow once a final release has shipped them
        deleteVersionPlans: false,
        // We have turned off both the changelog file and the GitHub release, which nx takes as nothing to do
        forceChangelogGeneration: true,
        ...onlyTheApps,
    });
    return { tag: `v${version}`, notes: projectChangelogs?.["element-web"]?.contents ?? "" };
}

/**
 * Run the command line.
 * @param args - the arguments after the script name.
 * @param print - writes a line of the result.
 * @param root - the workspace root.
 * @returns the process exit code.
 */
export async function main(args: string[], print: (line: string) => void, root = WORKSPACE_ROOT): Promise<number> {
    const [command, ...rest] = args;

    if (command === "check" && rest.length === 0) {
        const problems = findInvalidVersionPlans(root);
        problems.forEach(print);
        return problems.length ? 1 : 0;
    }

    if (command === "released" && rest.length === 1) {
        (await listAppPlansAt(rest[0], root)).forEach(print);
        return 0;
    }

    if (command === "draft" && rest.length <= 1) {
        const [notesFile] = rest;
        const { tag, notes } = await draftRelease(root);
        print(tag);
        if (notesFile) {
            writeFileSync(notesFile, notes);
        } else if (notes) {
            print(`\n${notes}`);
        }
        return 0;
    }

    print(USAGE);
    return 2;
}

// Run when executed directly rather than imported by the tests
if (argv[1] && realpathSync(argv[1]) === import.meta.filename) {
    // nx reports its progress on stdout. Send that to stderr, so stdout only has the result.
    const write = stdout.write.bind(stdout);
    stdout.write = stderr.write.bind(stderr);

    main(argv.slice(2), (line) => write(`${line}\n`)).then(
        (code) => (process.exitCode = code),
        (error: unknown) => {
            console.error(error);
            process.exitCode = 1;
        },
    );
}
