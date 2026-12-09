/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import {
    type MatrixClient,
    MatrixError,
    ProfileKeyMSC4175Timezone,
    ProfileKeyTimezone,
} from "matrix-js-sdk/src/matrix";
import { describe, it, expect, beforeEach, vi, type MockedObject } from "vitest";
import { getMockClientWithEventEmitter } from "test-utils";

import { fetchUserTimezone, formatTimeInTimezone } from "./userTimezone";

const userId = "@alice:example.org";

describe("fetchUserTimezone", () => {
    let client: MockedObject<MatrixClient>;

    beforeEach(() => {
        client = getMockClientWithEventEmitter({
            doesServerSupportExtendedProfiles: vi.fn().mockResolvedValue(true),
            getExtendedProfile: vi.fn(),
        });
    });

    it.each([[ProfileKeyTimezone], [ProfileKeyMSC4175Timezone]])("returns the timezone from %s", async (key) => {
        client.getExtendedProfile.mockResolvedValue({ [key]: "Europe/London" });
        await expect(fetchUserTimezone(client, userId)).resolves.toBe("Europe/London");
        expect(client.getExtendedProfile).toHaveBeenCalledWith(userId);
    });

    it("returns undefined when the server does not support extended profiles", async () => {
        client.doesServerSupportExtendedProfiles.mockResolvedValue(false);
        await expect(fetchUserTimezone(client, userId)).resolves.toBeUndefined();
        expect(client.getExtendedProfile).not.toHaveBeenCalled();
    });

    it("returns undefined when the timezone is not recognised", async () => {
        client.getExtendedProfile.mockResolvedValue({ [ProfileKeyTimezone]: "invalid-tz" });
        await expect(fetchUserTimezone(client, userId)).resolves.toBeUndefined();
    });

    it("returns undefined when the user has not set a timezone", async () => {
        client.getExtendedProfile.mockResolvedValue({});
        await expect(fetchUserTimezone(client, userId)).resolves.toBeUndefined();
    });

    it("returns undefined when the timezone is not a string", async () => {
        client.getExtendedProfile.mockResolvedValue({ [ProfileKeyTimezone]: 42 });
        await expect(fetchUserTimezone(client, userId)).resolves.toBeUndefined();
    });

    it("returns undefined when the user has no extended profile", async () => {
        client.getExtendedProfile.mockRejectedValue(new MatrixError({ errcode: "M_NOT_FOUND" }));
        await expect(fetchUserTimezone(client, userId)).resolves.toBeUndefined();
    });

    it("returns undefined when checking for extended profile support fails", async () => {
        client.doesServerSupportExtendedProfiles.mockRejectedValue(new Error("Network error"));
        await expect(fetchUserTimezone(client, userId)).resolves.toBeUndefined();
    });
});

describe("formatTimeInTimezone", () => {
    const date = new Date(Date.UTC(2026, 0, 15, 21, 41));

    it("formats the time in the given timezone", () => {
        expect(formatTimeInTimezone("Asia/Tokyo", false, date)).toContain("06:41");
    });

    it("uses a 12-hour clock when asked to", () => {
        expect(formatTimeInTimezone("UTC", true, date)).toMatch(/09:41\s?PM/i);
    });

    it("uses a 24-hour clock otherwise", () => {
        expect(formatTimeInTimezone("UTC", false, date)).toContain("21:41");
    });
});
