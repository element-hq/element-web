/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { latestFinalTag, nextVersion, previousFinalTag } from "./version.ts";

describe("latestFinalTag", () => {
    it("picks the highest final release, comparing numerically", () => {
        expect(latestFinalTag(["v1.12.9", "v1.12.10", "v1.11.99", "v1.12.11-rc.0"])).toBe("v1.12.10");
    });

    it("ignores module and package tags", () => {
        expect(latestFinalTag(["v1.0.0", "module/banner/v2.2.0", "@element-hq/web-shared-components@3.0.0"])).toBe(
            "v1.0.0",
        );
    });

    it("returns undefined when there is no final release", () => {
        expect(latestFinalTag(["v1.0.0-rc.0"])).toBeUndefined();
    });
});

describe("previousFinalTag", () => {
    const tags = ["v1.12.36", "v1.12.37-rc.0", "v1.12.37", "v1.12.38-rc.0", "module/banner/v9.0.0"];

    it("finds the final release a candidate or final release follows", () => {
        expect(previousFinalTag(tags, "v1.12.38-rc.0")).toBe("v1.12.37");
        expect(previousFinalTag(tags, "v1.12.38")).toBe("v1.12.37");
        expect(previousFinalTag(tags, "v1.12.37-rc.1")).toBe("v1.12.36");
    });

    it("compares versions, so a hotfix on an older line follows that line's release", () => {
        const lines = ["v26.11.0", "v26.12.0", "v26.12.1", "v27.1.0"];
        expect(previousFinalTag(lines, "v26.12.2")).toBe("v26.12.1");
        expect(previousFinalTag(lines, "v27.1.1-rc.0")).toBe("v27.1.0");
        expect(previousFinalTag(lines, "v27.2.0-rc.0")).toBe("v27.1.0");
    });

    it("returns undefined without an earlier final release, and rejects non-versions", () => {
        expect(previousFinalTag(tags, "v1.0.0")).toBeUndefined();
        expect(() => previousFinalTag(tags, "latest")).toThrow("Not a version");
    });
});

describe("nextVersion", () => {
    it("starts a new cycle at rc.0 after a final release", () => {
        expect(nextVersion(["v1.12.36", "v1.12.36-rc.0", "v1.12.36-rc.1"])).toBe("v1.12.37-rc.0");
    });

    it("continues the release candidates of the current cycle", () => {
        expect(nextVersion(["v1.12.36", "v1.12.37-rc.0", "v1.12.37-rc.1"])).toBe("v1.12.37-rc.2");
    });

    it("compares release candidate numbers numerically", () => {
        expect(nextVersion(["v1.0.0", "v1.0.1-rc.9", "v1.0.1-rc.10"])).toBe("v1.0.1-rc.11");
    });

    it("throws without a final release to bump from", () => {
        expect(() => nextVersion([])).toThrow("No final release tag");
    });
});
