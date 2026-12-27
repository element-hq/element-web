/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

import { UploadGalleryDialog } from "./UploadGalleryDialog";
import SettingsStore from "../../../settings/SettingsStore";
import { SettingLevel } from "../../../settings/SettingLevel";

describe("<UploadGalleryDialog />", () => {
    const files = [
        new File(["a"], "first.jpg", { type: "image/jpeg" }),
        new File(["b"], "second.png", { type: "image/png" }),
        new File(["c"], "third.webm", { type: "video/webm" }),
    ];

    beforeEach(() => {
        let count = 0;
        vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:preview-${count++}`);
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, null);
    });

    it("previews the items, removes one, and sends the rest with a caption", async () => {
        const onFinished = vi.fn();
        render(<UploadGalleryDialog files={files} otherFileCount={1} onFinished={onFinished} />);

        expect(screen.getByRole("dialog", { name: "Send as one gallery" })).toBeInTheDocument();
        expect(screen.getByRole("img", { name: "first.jpg" })).toHaveAttribute("src", "blob:preview-0");
        expect(screen.getByText("1 other file will be sent as a message of its own.")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Remove second.png" }));
        expect(screen.queryByRole("img", { name: "second.png" })).toBeNull();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");

        await userEvent.type(screen.getByRole("textbox", { name: "Caption (optional)" }), "Our trip");
        await userEvent.click(screen.getByRole("button", { name: "Send gallery" }));

        expect(onFinished).toHaveBeenCalledWith({
            files: [files[0], files[2]],
            caption: "Our trip",
            stripMetadata: undefined,
        });
    });

    it("goes back to sending the files one by one", async () => {
        const onFinished = vi.fn();
        render(<UploadGalleryDialog files={files} otherFileCount={0} onFinished={onFinished} />);

        await userEvent.click(screen.getByRole("button", { name: "Back" }));
        expect(onFinished).toHaveBeenCalledWith("back");
    });

    it("cancels when closed", async () => {
        const onFinished = vi.fn();
        render(<UploadGalleryDialog files={files} otherFileCount={0} onFinished={onFinished} />);

        await userEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(onFinished).toHaveBeenCalledWith();
    });

    it("offers to remove metadata when the labs feature is enabled, as chosen before", async () => {
        await SettingsStore.setValue("feature_strip_upload_metadata", null, SettingLevel.DEVICE, true);
        const onFinished = vi.fn();
        render(<UploadGalleryDialog files={files} otherFileCount={0} stripMetadata={false} onFinished={onFinished} />);

        const checkbox = screen.getByRole("checkbox", { name: "Remove location and other metadata" });
        expect(checkbox).not.toBeChecked();
        await userEvent.click(checkbox);
        await userEvent.click(screen.getByRole("button", { name: "Send gallery" }));

        expect(onFinished).toHaveBeenCalledWith(expect.objectContaining({ stripMetadata: true }));
    });
});
