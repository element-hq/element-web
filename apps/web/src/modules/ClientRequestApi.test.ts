/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClientRequestApi } from "./ClientRequestApi";

describe("ClientRequestApi", () => {
    const response = new Response();
    let authedFetch: ReturnType<typeof vi.fn<typeof fetch>>;
    let api: ClientRequestApi;

    beforeEach(() => {
        authedFetch = vi.fn().mockResolvedValue(response);
        const client = { http: { authedFetch } };
        api = new ClientRequestApi(() => client, new Set(["https://matrix.example.org"]));
    });

    it.each([
        ["a string", "https://matrix.example.org/foo"],
        ["a URL", new URL("https://matrix.example.org/foo")],
    ])("should make the request with the SDK for %s with a permitted origin", async (_, resource) => {
        const init = { method: "POST" };
        await expect(api.doAuthenticatedRequest(resource, init)).resolves.toBe(response);
        expect(authedFetch).toHaveBeenCalledWith(new URL("https://matrix.example.org/foo"), init);
    });

    it("should refuse a request to an origin that isn't permitted", async () => {
        await expect(api.doAuthenticatedRequest("https://matrix.example.org.evil.com/foo")).rejects.toThrow(
            "Requests are not permitted to https://matrix.example.org.evil.com",
        );
        expect(authedFetch).not.toHaveBeenCalled();
    });
});
