/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { git } from "../git.ts";
import { PLANS_DIR } from "../versionPlans.ts";

/** A throwaway git repository for tests, on branch `develop`. */
export class TempRepo {
    public readonly dir: string;

    public constructor() {
        this.dir = mkdtempSync(path.join(tmpdir(), "release-tools-"));
        this.git("init", "-q", "-b", "develop");
        // Keep the developer's global git config (signing, hooks) out of the tests
        this.git("config", "user.name", "Test");
        this.git("config", "user.email", "test@example.org");
        this.git("config", "commit.gpgsign", "false");
        this.git("config", "tag.gpgsign", "false");
        this.git("config", "core.hooksPath", "/dev/null");
        this.commit("Initial commit", { allowEmpty: true });
    }

    public git(...args: string[]): string {
        return git(args, this.dir);
    }

    public write(file: string, content: string): void {
        mkdirSync(path.dirname(path.join(this.dir, file)), { recursive: true });
        writeFileSync(path.join(this.dir, file), content);
    }

    /** Commit everything, as a squash merge of a pull request would. */
    public commit(subject: string, { author = "Test", allowEmpty = false } = {}): string {
        this.git("add", "-A");
        this.git(
            "commit",
            "-q",
            "-m",
            subject,
            `--author=${author} <${author.toLowerCase()}@example.org>`,
            ...(allowEmpty ? ["--allow-empty"] : []),
        );
        return this.git("rev-parse", "HEAD");
    }

    /** Write a version plan and commit it. */
    public addPlan(fileName: string, frontMatter: string, body: string, subject: string, author = "Test"): string {
        this.write(`${PLANS_DIR}/${fileName}`, `---\n${frontMatter}\n---\n\n${body}\n`);
        return this.commit(subject, { author });
    }

    public remove(): void {
        rmSync(this.dir, { recursive: true, force: true });
    }
}
