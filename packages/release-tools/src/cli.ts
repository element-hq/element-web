/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { realpathSync } from "node:fs";
import { argv, cwd as processCwd, env } from "node:process";
import { parseArgs } from "node:util";

import { Attributor } from "./attribution.ts";
import { consumePlans } from "./consume.ts";
import { git, listFilesAt, listTags } from "./git.ts";
import { buildEntries, renderNotes } from "./notes.ts";
import { checkPlans, type PlanCheckRunner } from "./planCheck.ts";
import { nextVersion, previousFinalTag } from "./version.ts";
import { findInvalidVersionPlans, isAppPlan, PLANS_DIR, readVersionPlans } from "./versionPlans.ts";

const USAGE = `Usage: node packages/release-tools/src/cli.ts <command>

Commands:
  version                          Print the tag for the next release candidate, e.g. v1.12.38-rc.0
  render <version>                 Print the release notes for <version>: app plans not in the previous final release
  check --base <sha> --head <sha>  Check that the plans a pull request needs were added by it
  consume <tag>                    Remove the app plans released in <tag> from the working tree`;

const MISSING_PLAN_HELP = `
This pull request changes Element Web or Element Desktop but doesn't add a version plan for the release notes.
Add a file with any unique name to .nx/version-plans/, for example .nx/version-plans/fix-the-thing.md:

    ---
    element-apps: fix
    ---

    Fix the thing that was broken

Use \`element-apps\` for changes to both apps, \`element-web\` or \`element-desktop\` for changes to one of them, and
\`feat\`, \`fix\` or \`feat!\` for a feature, bug fix or breaking change. Each plan names one project: a change to
several needs one plan for each.
If the change isn't user-facing, label the pull request \`T-Task\` instead.
See CONTRIBUTING.md for details.`;

/** Environment and output for {@link main}; injectable for tests. */
export interface CliContext {
    /** Repository root. */
    cwd: string;
    env: Record<string, string | undefined>;
    stdout: (text: string) => void;
    stderr: (text: string) => void;
    fetch?: typeof fetch;
    runPlanCheck?: PlanCheckRunner;
}

/**
 * Run a command.
 * @returns the process exit code.
 */
export async function main(argv: string[], context: CliContext): Promise<number> {
    const { cwd, env, stdout, stderr } = context;
    const { positionals, values } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: { base: { type: "string" }, head: { type: "string" } },
    });
    const [command, ...args] = positionals;

    switch (command) {
        case "version": {
            stdout(nextVersion(listTags(cwd)));
            return 0;
        }
        case "render": {
            const [version] = args;
            if (!version) break;
            // Plans are never removed from release branches, so leave out those the previous final release had
            const previous = previousFinalTag(listTags(cwd), version);
            const released = new Set(previous ? listFilesAt(previous, PLANS_DIR, cwd) : []);
            const plans = readVersionPlans(cwd).filter((plan) => isAppPlan(plan) && !released.has(plan.fileName));
            const repository = env.GITHUB_REPOSITORY ?? "element-hq/element-web";
            const attributor = new Attributor({ cwd, repository, token: env.GITHUB_TOKEN, fetch: context.fetch });
            const entries = await buildEntries(plans, attributor);
            stdout(renderNotes(entries, `https://github.com/${repository}`));
            return 0;
        }
        case "check": {
            if (!values.base || !values.head) break;
            // nx accepts plans naming several projects, so enforce our one-project rule first
            const problems = findInvalidVersionPlans(cwd);
            if (problems.length) {
                for (const problem of problems) stderr(problem);
                return 1;
            }
            const status = checkPlans({ base: values.base, head: values.head, cwd, run: context.runPlanCheck });
            if (status !== 0) stderr(MISSING_PLAN_HELP);
            return status;
        }
        case "consume": {
            if (!args[0]) break;
            for (const fileName of consumePlans(args[0], cwd)) stdout(fileName);
            return 0;
        }
    }
    stderr(USAGE);
    return 2;
}

// Run when executed directly rather than imported by the tests
if (argv[1] && realpathSync(argv[1]) === import.meta.filename) {
    const context: CliContext = {
        cwd: git(["rev-parse", "--show-toplevel"], processCwd()),
        env,
        stdout: (text) => console.log(text),
        stderr: (text) => console.error(text),
    };
    main(argv.slice(2), context).then(
        (code) => (process.exitCode = code),
        (error: unknown) => {
            console.error(error);
            process.exitCode = 1;
        },
    );
}
