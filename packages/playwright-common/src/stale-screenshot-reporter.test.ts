/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FullConfig } from "@playwright/test";
import { type TestCase } from "@playwright/test/reporter";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import StaleScreenshotReporter, { ANNOTATION } from "./stale-screenshot-reporter.js";

const FILE = "/home/runner/work/element-web/element-web/apps/web/playwright/e2e/room/room.spec.ts";

interface FakeTest {
    project?: string;
    title?: string;
    tags?: string[];
    /** The snapshot files the test compared against. */
    screenshots?: string[];
    outcome?: ReturnType<TestCase["outcome"]>;
    expectedStatus?: TestCase["expectedStatus"];
}

function fakeTest({
    project = "Chrome",
    title = "renders the room",
    tags = ["@screenshot"],
    screenshots = [],
    outcome = "expected",
    expectedStatus = "passed",
}: FakeTest): TestCase {
    return {
        id: `${project}-${title}`,
        title,
        tags,
        annotations: screenshots.map((description) => ({ type: ANNOTATION, description })),
        ok: () => outcome !== "unexpected",
        outcome: () => outcome,
        expectedStatus,
        location: { file: FILE, line: 12, column: 5 },
        titlePath: () => ["", project, "room/room.spec.ts", "Room", title],
    } as unknown as TestCase;
}

describe("StaleScreenshotReporter", () => {
    let snapshotDir: string;
    let reporter: StaleScreenshotReporter;
    let exit: ReturnType<typeof vi.spyOn>;
    let errors: string[];

    beforeEach(async () => {
        snapshotDir = await mkdtemp(path.join(tmpdir(), "stale-screenshots-"));
        reporter = new StaleScreenshotReporter();
        reporter.onBegin({ projects: [{ snapshotDir }] } as unknown as FullConfig);
        exit = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);
        errors = [];
        vi.spyOn(console, "error").mockImplementation((...args) => void errors.push(args.join(" ")));
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        await rm(snapshotDir, { recursive: true });
    });

    /** Adds a snapshot file to disk and returns its path. */
    async function snapshot(name: string): Promise<string> {
        const file = path.join(snapshotDir, name);
        await writeFile(file, "");
        return file;
    }

    it("passes when every tagged test took a screenshot", async () => {
        reporter.onTestEnd(fakeTest({ screenshots: [await snapshot("room-linux.png")] }));
        await reporter.onExit();

        expect(errors).toEqual([]);
        expect(exit).not.toHaveBeenCalled();
    });

    it("fails for a tagged test which took no screenshot", async () => {
        reporter.onTestEnd(fakeTest({}));
        await reporter.onExit();

        expect(errors).toEqual([
            `Test "Room › renders the room" is tagged @screenshot but did not call toMatchScreenshot() ${FILE}:12`,
        ]);
        expect(exit).toHaveBeenCalledWith(1);
    });

    it("points GitHub at the line of the test", async () => {
        vi.stubEnv("GITHUB_ACTIONS", "true");
        reporter.onTestEnd(fakeTest({}));
        await reporter.onExit();

        expect(console.log).toHaveBeenCalledWith(
            `::error file=${FILE},line=12::Test "Room › renders the room" is tagged @screenshot but did not call toMatchScreenshot()`,
        );
    });

    it("accepts a test which only takes its screenshot in some projects", async () => {
        reporter.onTestEnd(fakeTest({ project: "Firefox" }));
        reporter.onTestEnd(fakeTest({ project: "Chrome", screenshots: [await snapshot("room-linux.png")] }));
        reporter.onTestEnd(fakeTest({ project: "WebKit" }));
        await reporter.onExit();

        expect(errors).toEqual([]);
    });

    it.each([
        ["is not tagged", { tags: [] }],
        ["was skipped", { outcome: "skipped" as const }],
        ["is expected to fail", { expectedStatus: "failed" as const }],
    ])("ignores a test without a screenshot which %s", async (_description, test) => {
        reporter.onTestEnd(fakeTest(test));
        await reporter.onExit();

        expect(errors).toEqual([]);
    });

    it("still reports stale tags when other tests failed", async () => {
        reporter.onTestEnd(fakeTest({ title: "takes nothing" }));
        reporter.onTestEnd(fakeTest({ title: "breaks", outcome: "unexpected" }));
        await reporter.onExit();

        expect(errors).toEqual([
            `Test "Room › takes nothing" is tagged @screenshot but did not call toMatchScreenshot() ${FILE}:12`,
            "1 tests failed, skipping stale screenshot reporter. ",
        ]);
    });

    it("still reports a snapshot file which no test used", async () => {
        const stale = await snapshot("old-linux.png");
        reporter.onTestEnd(fakeTest({ screenshots: [await snapshot("room-linux.png")] }));
        await reporter.onExit();

        expect(errors).toEqual([`Stale screenshot file ${stale}`]);
    });
});
