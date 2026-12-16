/*
Copyright 2024 - 2025 New Vector Ltd.
Copyright 2024 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Test reporter which compares the reported screenshots vs those on disk to find stale screenshots,
 * and finds tests which are tagged `@screenshot` but take no screenshots.
 * Only intended to run from within GitHub Actions
 */

import path from "node:path";
import { glob } from "node:fs/promises";
import { type Reporter, type TestCase } from "@playwright/test/reporter";
import { type FullConfig } from "@playwright/test";

/**
 * The annotation type used to mark screenshots in tests.
 * `_` prefix hides it from the HTML reporter
 */
export const ANNOTATION = "_screenshot";

/** The tag which marks a test as taking screenshots. */
const TAG = "@screenshot";

/** A test tagged {@link TAG}, across every project it ran in. */
interface TaggedTest {
    file: string;
    line: number;
    title: string;
    /** Whether any passing run of the test took a screenshot. */
    tookScreenshot: boolean;
}

class StaleScreenshotReporter implements Reporter {
    private readonly snapshotRoots = new Set<string>();
    private readonly screenshots = new Set<string>();
    private readonly failing = new Set<string>();
    /** Tagged tests which passed in at least one project, keyed by where they are defined and their title. */
    private readonly tagged = new Map<string, TaggedTest>();
    private success = true;

    public onBegin(config: FullConfig): void {
        for (const project of config.projects) {
            this.snapshotRoots.add(project.snapshotDir);
        }
    }

    public onTestEnd(test: TestCase): void {
        if (!test.ok()) {
            this.failing.add(test.id);
            return;
        }
        this.failing.delete(test.id); // delete if passed on re-run

        let tookScreenshot = false;
        for (const annotation of test.annotations) {
            if (annotation.type !== ANNOTATION) continue;
            tookScreenshot = true;
            if (annotation.description) this.screenshots.add(annotation.description);
        }

        // A test which was skipped, or which is expected to fail, may never reach its screenshot
        if (!test.tags.includes(TAG) || test.outcome() === "skipped" || test.expectedStatus !== "passed") return;

        // The same test runs once per project, and may only take its screenshot in some of them
        const { file, line } = test.location;
        const title = test.titlePath().slice(3).join(" › ");
        const key = `${file}:${line} ${title}`;
        const entry = this.tagged.get(key) ?? { file, line, title, tookScreenshot: false };
        entry.tookScreenshot ||= tookScreenshot;
        this.tagged.set(key, entry);
    }

    private error(msg: string, file: string, line?: number) {
        if (process.env.GITHUB_ACTIONS) {
            console.log(`::error file=${file}${line ? `,line=${line}` : ""}::${msg}`);
        }
        console.error(msg, line ? `${file}:${line}` : file);
        this.success = false;
    }

    /** A test which is tagged but takes no screenshot is run for nothing whenever screenshots are updated. */
    private checkStaleTags(): void {
        for (const { file, line, title, tookScreenshot } of this.tagged.values()) {
            if (tookScreenshot) continue;
            this.error(`Test "${title}" is tagged ${TAG} but did not call toMatchScreenshot()`, file, line);
        }
    }

    private async checkStaleScreenshots(): Promise<void> {
        if (!this.snapshotRoots.size) {
            this.error("No snapshot directories found, did you set the snapshotDir in your Playwright config?", "");
            return;
        }

        const screenshotFiles = new Set<string>();
        for (const snapshotRoot of this.snapshotRoots) {
            for await (const file of glob(`**/*.png`, { cwd: snapshotRoot })) {
                screenshotFiles.add(path.join(snapshotRoot, file));
            }
        }

        for (const screenshot of screenshotFiles) {
            if (screenshot.split("-").at(-1) !== "linux.png") {
                this.error(
                    "Found screenshot belonging to different platform, this should not be checked in",
                    screenshot,
                );
            }
        }
        for (const screenshot of this.screenshots) {
            screenshotFiles.delete(screenshot);
        }
        if (screenshotFiles.size > 0) {
            for (const screenshot of screenshotFiles) {
                this.error("Stale screenshot file", screenshot);
            }
        }
    }

    public async onExit(): Promise<void> {
        // This only looks at tests which passed, so it is safe to run whatever else failed
        this.checkStaleTags();

        if (this.failing.size) {
            this.error(`${this.failing.size} tests failed, skipping stale screenshot reporter.`, "");
        } else {
            await this.checkStaleScreenshots();
        }

        if (!this.success) {
            process.exit(1);
        }
    }
}

export default StaleScreenshotReporter;
