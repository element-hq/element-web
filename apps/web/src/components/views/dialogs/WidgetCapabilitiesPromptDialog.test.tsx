/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "test-utils-rtl";
import { stubClient } from "test-utils";
import React from "react";
import userEvent from "@testing-library/user-event";
import { WidgetKind } from "matrix-widget-api";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { WidgetCapabilitiesPromptDialog } from "./WidgetCapabilitiesPromptDialog";

const RECEIVE_MESSAGES = "org.matrix.msc2762.receive.event:m.room.message";
const NAVIGATE = "org.matrix.msc2931.navigate";

describe("WidgetCapabilitiesPromptDialog", () => {
    const onFinished = vi.fn();
    let client: MatrixClient;

    beforeEach(() => {
        client = stubClient();
        onFinished.mockClear();
    });

    function renderDialog(): void {
        render(
            <WidgetCapabilitiesPromptDialog
                requestedCapabilities={new Set([RECEIVE_MESSAGES, NAVIGATE])}
                widgetKind={WidgetKind.Room}
                client={client}
                onFinished={onFinished}
            />,
        );
    }

    it("shows a checkbox for each requested capability", () => {
        renderDialog();

        expect(screen.getByRole("dialog", { name: "Approve widget permissions" })).toBeInTheDocument();
        expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    });

    it("finishes with the capabilities the user left ticked", async () => {
        const user = userEvent.setup();
        renderDialog();

        await user.click(screen.getByRole("checkbox", { name: "See messages posted to this room" }));
        await user.click(screen.getByRole("button", { name: "Approve" }));

        expect(onFinished).toHaveBeenCalledWith({ approved: [NAVIGATE], remember: true });
    });

    it("finishes with nothing approved when the user declines all", async () => {
        const user = userEvent.setup();
        renderDialog();

        await user.click(screen.getByRole("switch", { name: "Remember my selection for this widget" }));
        await user.click(screen.getByRole("button", { name: "Decline All" }));

        expect(onFinished).toHaveBeenCalledWith({ approved: [], remember: false });
    });
});
