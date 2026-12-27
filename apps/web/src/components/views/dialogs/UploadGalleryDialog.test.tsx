/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, render, screen, waitFor } from "test-utils-rtl";
import { flushPromises } from "test-utils";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach, afterEach, type Mock } from "vitest";

import { UploadGalleryDialog } from "./UploadGalleryDialog";
import { GalleryUploadViewModel } from "../../../viewmodels/room/GalleryUploadViewModel";
import Modal from "../../../Modal";
import ErrorDialog from "./ErrorDialog";

describe("<UploadGalleryDialog />", () => {
    const files = [
        new File(["a"], "first.jpg", { type: "image/jpeg" }),
        new File(["b"], "second.png", { type: "image/png" }),
        new File(["c"], "third.webm", { type: "video/webm" }),
    ];
    let vm: GalleryUploadViewModel;
    let onFinished: Mock;

    function createVm(stripMetadata?: boolean): GalleryUploadViewModel {
        // Pass the choice from the view model on to the dialog, as whoever opens the dialog does
        return new GalleryUploadViewModel({
            files,
            otherFileCount: 1,
            stripMetadata,
            encrypted: false,
            onFinished: (choice) => onFinished(choice),
        });
    }

    beforeEach(() => {
        let count = 0;
        vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:preview-${count++}`);
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
        onFinished = vi.fn();
        vm = createVm();
    });

    afterEach(async () => {
        await act(async () => {
            Modal.forceCloseAllModals();
            await flushPromises();
        });
        vm.dispose();
        vi.restoreAllMocks();
    });

    it("previews the items, removes one, and sends the rest with a caption", async () => {
        render(<UploadGalleryDialog vm={vm} onFinished={onFinished} />);

        expect(screen.getByRole("dialog", { name: "Send as one gallery" })).toBeInTheDocument();
        expect(screen.getByRole("img", { name: "first.jpg" })).toHaveAttribute("src", "blob:preview-0");
        expect(screen.getByText("1 other file will be sent as a message of its own.")).toBeInTheDocument();
        expect(screen.getByRole("textbox", { name: "Caption (optional)" })).toHaveFocus();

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

    it("keeps the changes while another dialog is shown on top of it", async () => {
        Modal.createDialog(UploadGalleryDialog, { vm });
        await userEvent.click(await screen.findByRole("button", { name: "Remove second.png" }));
        await userEvent.type(screen.getByRole("textbox", { name: "Caption (optional)" }), "Our trip");

        // Only the dialog on top is shown
        const error = Modal.createDialog(ErrorDialog, { title: "Upload Failed", description: "Failed" });
        await waitFor(() => expect(screen.queryByRole("img", { name: "first.jpg" })).toBeNull());
        await act(async () => {
            error.close();
            await flushPromises();
        });

        expect(await screen.findByRole("img", { name: "first.jpg" })).toBeInTheDocument();
        expect(screen.queryByRole("img", { name: "second.png" })).toBeNull();
        expect(screen.getByRole("textbox", { name: "Caption (optional)" })).toHaveValue("Our trip");
    });

    it("goes back to sending the files one by one", async () => {
        render(<UploadGalleryDialog vm={vm} onFinished={onFinished} />);

        await userEvent.click(screen.getByRole("button", { name: "Back" }));
        expect(onFinished).toHaveBeenCalledWith("back");
    });

    it("cancels when closed", async () => {
        render(<UploadGalleryDialog vm={vm} onFinished={onFinished} />);

        await userEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(onFinished).toHaveBeenCalledWith();
    });

    it("sends the choice about metadata", async () => {
        vm.dispose();
        vm = createVm(false);
        render(<UploadGalleryDialog vm={vm} onFinished={onFinished} />);

        const checkbox = screen.getByRole("checkbox", { name: "Remove location and other metadata" });
        expect(checkbox).not.toBeChecked();
        await userEvent.click(checkbox);
        await userEvent.click(screen.getByRole("button", { name: "Send gallery" }));

        expect(onFinished).toHaveBeenCalledWith(expect.objectContaining({ stripMetadata: true }));
    });
});
