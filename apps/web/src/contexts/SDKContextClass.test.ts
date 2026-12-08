/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { createTestClient, TestSDKContext } from "test-utils";

import { SDKContextClass } from "./SDKContextClass";
import { UserProfilesStore } from "../stores/UserProfilesStore";
import { MultiSelectInstanceStore } from "../stores/multi-select/MultiSelectInstanceStore";
import SettingsStore from "../settings/SettingsStore";

describe("SDKContextClass", () => {
    let sdkContext: TestSDKContext;
    let client: MatrixClient;

    beforeAll(() => {
        client = createTestClient();
    });

    beforeEach(() => {
        sdkContext = new TestSDKContext();
    });

    it("instance should always return the same instance", () => {
        const globalInstance = SDKContextClass.instance;
        expect(SDKContextClass.instance).toBe(globalInstance);
    });

    it("userProfilesStore should raise an error without a client", () => {
        expect(() => sdkContext.userProfilesStore).toThrow("Unable to create UserProfilesStore without a client");
    });

    it("onLoggedOut should forget the saved scroll positions", () => {
        sdkContext.roomScrollStateStore.setScrollState("!room:example.org", {
            focussedEvent: "$event",
            pixelOffset: 0,
        });
        expect(sdkContext.roomScrollStateStore.getScrollState("!room:example.org")).toBeDefined();

        sdkContext.onLoggedOut();

        expect(sdkContext.roomScrollStateStore.getScrollState("!room:example.org")).toBeUndefined();
    });

    describe("multiSelectInstanceStore", () => {
        const enableMultiSelect = (enabled: boolean): void => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation(
                (name: string) => name === "feature_multi_select_forward" && enabled,
            );
        };

        it("is null when the Labs flag is off", () => {
            enableMultiSelect(false);

            expect(sdkContext.multiSelectInstanceStore).toBeNull();
            expect(sdkContext._MultiSelectInstanceStore).toBeUndefined();
        });

        it("returns the same store while the Labs flag is on", () => {
            enableMultiSelect(true);

            const store = sdkContext.multiSelectInstanceStore;
            expect(store).toBeInstanceOf(MultiSelectInstanceStore);
            expect(sdkContext.multiSelectInstanceStore).toBe(store);
        });

        it("stops handing out the store when the Labs flag is turned off, and reuses it when turned on again", () => {
            enableMultiSelect(true);
            const store = sdkContext.multiSelectInstanceStore;

            enableMultiSelect(false);
            expect(sdkContext.multiSelectInstanceStore).toBeNull();

            enableMultiSelect(true);
            expect(sdkContext.multiSelectInstanceStore).toBe(store);
        });
    });

    describe("when SDKContext has a client", () => {
        beforeEach(() => {
            sdkContext._client = client;
        });

        it("userProfilesStore should return a UserProfilesStore", () => {
            const store = sdkContext.userProfilesStore;
            expect(store).toBeInstanceOf(UserProfilesStore);
            // it should return the same instance
            expect(sdkContext.userProfilesStore).toBe(store);
        });

        it("onLoggedOut should clear the UserProfilesStore", () => {
            const store = sdkContext.userProfilesStore;
            sdkContext.onLoggedOut();
            sdkContext._client = client;
            expect(sdkContext.userProfilesStore).not.toBe(store);
        });
    });
});
