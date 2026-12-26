/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { stubClient } from "test-utils";

import Modal from "../Modal";
import { WidgetCapabilitiesPromptDialog } from "../components/views/dialogs/WidgetCapabilitiesPromptDialog";
import { promptForWidgetMediaPermissions } from "./WidgetMediaPermissions";

const ORIGIN = "https://widget.example.org";
const REQUEST = {
    id: "req",
    origin: ORIGIN,
    permissions: ["camera", "microphone"] as Array<"camera" | "microphone">,
};

function mockDialogResult(result?: { approved: string[]; remember: boolean }): void {
    vi.spyOn(Modal, "createDialog").mockReturnValue({
        finished: Promise.resolve([result]),
        close: vi.fn(),
    } as unknown as ReturnType<typeof Modal.createDialog>);
}

describe("promptForWidgetMediaPermissions", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        stubClient();
    });

    it("shows the capabilities dialog naming the site", async () => {
        mockDialogResult({ approved: ["camera", "microphone"], remember: true });
        await promptForWidgetMediaPermissions(REQUEST);

        const [component, props] = vi.mocked(Modal.createDialog).mock.calls[0];
        expect(component).toBe(WidgetCapabilitiesPromptDialog);
        expect(props?.requestedCapabilities).toEqual(new Set(["camera", "microphone"]));
        expect(props?.description).toBe("widget.example.org would like to:");
        expect(props?.rememberLabel).toBe("Remember my selection for this site");
        expect(props?.getCapabilityText?.("camera").primary).toBe("Use your camera");
        expect(props?.getCapabilityText?.("microphone").primary).toBe("Use your microphone");
    });

    it("keeps a non-default port in the site name", async () => {
        mockDialogResult(undefined);
        await promptForWidgetMediaPermissions({ ...REQUEST, origin: "https://widget.example.org:8443" });

        const [, props] = vi.mocked(Modal.createDialog).mock.calls[0];
        expect(props?.description).toBe("widget.example.org:8443 would like to:");
    });

    it("returns the devices the user approved and whether to remember", async () => {
        mockDialogResult({ approved: ["microphone"], remember: false });
        await expect(promptForWidgetMediaPermissions(REQUEST)).resolves.toEqual({
            approved: ["microphone"],
            remember: false,
        });
    });

    it("only returns devices which were asked about", async () => {
        mockDialogResult({ approved: ["camera", "microphone"], remember: true });
        await expect(promptForWidgetMediaPermissions({ ...REQUEST, permissions: ["camera"] })).resolves.toEqual({
            approved: ["camera"],
            remember: true,
        });
    });

    it("returns undefined when the dialog is closed without an answer", async () => {
        mockDialogResult(undefined);
        await expect(promptForWidgetMediaPermissions(REQUEST)).resolves.toBeUndefined();
    });
});
