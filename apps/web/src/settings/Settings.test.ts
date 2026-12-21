/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { mockPlatformPeg, unmockPlatformPeg } from "test-utils";

import { SettingLevel } from "./SettingLevel";
import SettingsStore from "./SettingsStore";

describe("Settings", () => {
    describe("feature_element_call_document_pip", () => {
        beforeEach(async () => {
            mockPlatformPeg({ supportsPipWindow: () => true, reload: vi.fn() });
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, true);
            await SettingsStore.setValue("feature_element_call_document_pip", null, SettingLevel.DEVICE, true);
        });

        afterEach(async () => {
            await SettingsStore.setValue("feature_element_call_document_pip", null, SettingLevel.DEVICE, null);
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, null);
            unmockPlatformPeg();
        });

        it("leaves the flag alone where the platform can open the window", () => {
            expect(SettingsStore.getValue("feature_element_call_document_pip")).toBe(true);
            expect(SettingsStore.canSetValue("feature_element_call_document_pip", null, SettingLevel.DEVICE)).toBe(
                true,
            );
            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBeUndefined();
        });

        it("keeps the flag off and explains why where the platform cannot open the window", () => {
            mockPlatformPeg({ supportsPipWindow: () => false, reload: vi.fn() });

            expect(SettingsStore.getValue("feature_element_call_document_pip")).toBe(false);
            expect(SettingsStore.canSetValue("feature_element_call_document_pip", null, SettingLevel.DEVICE)).toBe(
                false,
            );
            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBe(
                "Not supported by this browser.",
            );
        });

        it("keeps the flag off and explains why without the React component", async () => {
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, false);

            expect(SettingsStore.getValue("feature_element_call_document_pip")).toBe(false);
            expect(SettingsStore.canSetValue("feature_element_call_document_pip", null, SettingLevel.DEVICE)).toBe(
                false,
            );
            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBe(
                "Requires rendering Element Call as a React component.",
            );
        });

        it("shows the platform's reason when the React component is also off", async () => {
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, false);
            mockPlatformPeg({ supportsPipWindow: () => false, reload: vi.fn() });

            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBe(
                "Not supported by this browser.",
            );
        });
    });

    describe("feature_retention", () => {
        afterEach(async () => {
            await SettingsStore.setValue("feature_simplified_sliding_sync", null, SettingLevel.DEVICE, null);
        });

        it("explains why it is off while Sliding Sync is enabled", async () => {
            await SettingsStore.setValue("feature_simplified_sliding_sync", null, SettingLevel.DEVICE, true);

            expect(SettingsStore.getValue("feature_retention")).toBe(false);
            expect(SettingsStore.disabledMessage("feature_retention")).toBe(
                "Retention policy cannot be enabled while Sliding Sync is enabled.",
            );
        });
    });
});
