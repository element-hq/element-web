/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "test-utils-rtl";

import LabsUserSettingsTab from "./LabsUserSettingsTab";
import SettingsStore from "../../../../../settings/SettingsStore";
import SdkConfig from "../../../../../SdkConfig";

describe("<LabsUserSettingsTab />", () => {
    const getComponent = () => <LabsUserSettingsTab />;

    const settingsValueSpy = vi.spyOn(SettingsStore, "getValue");

    beforeEach(() => {
        vi.clearAllMocks();
        settingsValueSpy.mockReturnValue(false);
        SdkConfig.reset();
        SdkConfig.add({ brand: "BrandedClient" });
        localStorage.clear();
    });

    it("renders settings marked as beta as beta cards", () => {
        render(getComponent());
        expect(screen.getByText("Upcoming features").parentElement!).toMatchSnapshot();
    });

    it("does not render non-beta labs settings when disabled in config", () => {
        const sdkConfigSpy = vi.spyOn(SdkConfig, "get");
        render(getComponent());
        expect(sdkConfigSpy).toHaveBeenCalledWith("show_labs_settings");

        // only section is beta section
        expect(screen.queryByText("Early previews")).not.toBeInTheDocument();
    });

    it("renders non-beta labs settings when enabled in config", () => {
        // enable labs
        SdkConfig.add({ show_labs_settings: true });
        const { container } = render(getComponent());

        // non-beta labs section
        expect(screen.getByText("Early previews")).toBeInTheDocument();
        const labsSections = container.getElementsByClassName("mx_SettingsSubsection");
        expect(labsSections).toHaveLength(8);
    });

    it("describes reloads before changing a setting and preserves existing help text", () => {
        SdkConfig.add({ show_labs_settings: true });
        render(getComponent());

        const warning = "⚠️ Changing this setting reloads BrandedClient.";
        expect(
            screen.getByRole("switch", { name: "Improved timeline scrolling and navigation" }),
        ).toHaveAccessibleDescription(`Currently experimental. ${warning}`);
        expect(
            screen.getByRole("switch", { name: "Let moderators hide messages pending moderation." }),
        ).toHaveAccessibleDescription(warning);
        expect(
            screen.getByRole("switch", { name: "Show info about bridges in room settings" }),
        ).not.toHaveAccessibleDescription(/reloads/);
    });

    it("keeps the reason a setting is disabled without prompting for a reload", () => {
        SdkConfig.add({ show_labs_settings: true });
        settingsValueSpy.mockImplementation((name) => name === "feature_simplified_sliding_sync");
        render(getComponent());

        const retention = screen.getByRole("switch", { name: "Message retention policy" });
        expect(retention).toBeDisabled();
        expect(retention).not.toHaveAccessibleDescription(/reloads/);
        expect(
            screen.getByText("Retention policy cannot be enabled while Sliding Sync is enabled."),
        ).toBeInTheDocument();
    });
});
