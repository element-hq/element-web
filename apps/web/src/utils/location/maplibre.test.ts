/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";

vi.mock("maplibre-gl");

describe("maplibre worker URL", () => {
    it("points maplibre at the worker Vite builds for it", async () => {
        const { setWorkerUrl } = await import("./maplibre");

        expect(setWorkerUrl).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("maplibre-gl-worker"));
    });
});
