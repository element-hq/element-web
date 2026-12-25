/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect } from "vitest";

import UploadFailureDialog from "./UploadFailureDialog.tsx";
import type ContentMessages from "../../../ContentMessages";

describe("<UploadFailureDialog />", () => {
    const contentMessages = { getUploadLimit: () => 1024 } as unknown as ContentMessages;
    const emptyFile = (name: string): File => new File([], name);

    it("says a single file is empty", () => {
        render(
            <UploadFailureDialog
                reason="empty"
                badFiles={[emptyFile("a.gif")]}
                totalFiles={1}
                contentMessages={contentMessages}
                onFinished={vi.fn()}
            />,
        );

        expect(screen.getByText(/This file is/)).toHaveTextContent("This file is empty, so it can't be uploaded.");
        expect(screen.getByRole("button", { name: "OK" })).toBeInTheDocument();
    });

    it("says all of the files are empty", () => {
        render(
            <UploadFailureDialog
                reason="empty"
                badFiles={[emptyFile("a.gif"), emptyFile("b.gif")]}
                totalFiles={2}
                contentMessages={contentMessages}
                onFinished={vi.fn()}
            />,
        );

        expect(screen.getByText(/These files are/)).toHaveTextContent(
            "These files are empty, so they can't be uploaded.",
        );
    });

    it("offers to upload the files which are not empty", async () => {
        const onFinished = vi.fn();
        render(
            <UploadFailureDialog
                reason="empty"
                badFiles={[emptyFile("a.gif")]}
                totalFiles={3}
                contentMessages={contentMessages}
                onFinished={onFinished}
            />,
        );

        expect(screen.getByText(/Some files are/)).toHaveTextContent(
            "Some files are empty, so they can't be uploaded.",
        );
        await userEvent.click(screen.getByRole("button", { name: "Upload 2 other files" }));
        expect(onFinished).toHaveBeenCalledWith(true);
    });

    it("says a file is too large unless told otherwise", () => {
        render(
            <UploadFailureDialog
                badFiles={[new File(["content"], "a.gif")]}
                totalFiles={1}
                contentMessages={contentMessages}
                onFinished={vi.fn()}
            />,
        );

        expect(screen.getByText(/This file is/)).toHaveTextContent("This file is too large to upload.");
    });
});
