/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, waitFor, within } from "test-utils-rtl";
import { mockPlatformPeg, unmockPlatformPeg } from "test-utils";
import userEvent from "@testing-library/user-event";

import { WidgetMediaPermissionsSettings } from "./WidgetMediaPermissionsSettings";
import type { WidgetMediaPermission, WidgetMediaPermissionDecisions } from "../../../widgets/WidgetMediaPermissions";

const WIDGET = "https://widget.example.org";
const OTHER = "https://other.example.org";
/** Origins are shown without their scheme, like the prompt */
const WIDGET_HOST = "widget.example.org";

describe("<WidgetMediaPermissionsSettings />", () => {
    let saved: Record<string, WidgetMediaPermissionDecisions>;

    beforeEach(() => {
        saved = {};
        mockPlatformPeg({
            getWidgetMediaPermissions: async () => structuredClone(saved),
            setWidgetMediaPermission: async (
                origin: string,
                permission: WidgetMediaPermission,
                allowed: boolean | null,
            ) => {
                const { [origin]: existing, ...others } = saved;
                const updated = { ...existing, [permission]: allowed ?? undefined };
                if (updated[permission] === undefined) delete updated[permission];
                saved = Object.keys(updated).length > 0 ? { ...others, [origin]: updated } : others;
            },
        });
    });

    afterEach(() => {
        unmockPlatformPeg();
        vi.restoreAllMocks();
    });

    /** Expand the entry for an origin and return it */
    async function expand(host: string): Promise<HTMLElement> {
        const header = await screen.findByRole("button", { name: host });
        expect(header).toHaveAttribute("aria-expanded", "false");
        await userEvent.click(header);
        expect(header).toHaveAttribute("aria-expanded", "true");
        return header.closest<HTMLElement>(".mx_WidgetMediaPermissionsSettings_entry")!;
    }

    it("says when there are no saved answers", async () => {
        render(<WidgetMediaPermissionsSettings />);
        await expect(
            screen.findByText("You haven't allowed or blocked any widgets from using your camera or microphone."),
        ).resolves.toBeInTheDocument();
    });

    it("lists each origin collapsed, without its scheme, in order", async () => {
        saved = { [WIDGET]: { camera: true }, ["http://alpha.example.org:8080"]: { microphone: true } };
        render(<WidgetMediaPermissionsSettings />);

        await screen.findByRole("button", { name: WIDGET_HOST });
        const headers = screen.getAllByRole("button", { expanded: false });
        expect(headers.map((header) => header.textContent)).toEqual(["alpha.example.org:8080", WIDGET_HOST]);
        expect(screen.queryByLabelText("Camera")).not.toBeInTheDocument();
    });

    it("shows an origin's saved answers when expanded", async () => {
        saved = { [WIDGET]: { camera: true, microphone: false } };
        render(<WidgetMediaPermissionsSettings />);

        const entry = await expand(WIDGET_HOST);
        expect(within(entry).getByLabelText("Camera")).toHaveValue("allow");
        expect(within(entry).getByLabelText("Microphone")).toHaveValue("block");
    });

    it("collapses an expanded origin", async () => {
        saved = { [WIDGET]: { camera: true } };
        render(<WidgetMediaPermissionsSettings />);

        await expand(WIDGET_HOST);
        await userEvent.click(screen.getByRole("button", { name: WIDGET_HOST }));

        expect(screen.queryByLabelText("Camera")).not.toBeInTheDocument();
    });

    it("changes a saved answer for that origin only", async () => {
        saved = { [WIDGET]: { camera: true }, [OTHER]: { camera: true } };
        render(<WidgetMediaPermissionsSettings />);

        const entry = await expand(WIDGET_HOST);
        await userEvent.selectOptions(within(entry).getByLabelText("Camera"), "block");

        await waitFor(() => expect(saved).toEqual({ [WIDGET]: { camera: false }, [OTHER]: { camera: true } }));
    });

    it("forgets an answer when set to always ask", async () => {
        saved = { [WIDGET]: { camera: true, microphone: true } };
        render(<WidgetMediaPermissionsSettings />);

        await expand(WIDGET_HOST);
        await userEvent.selectOptions(screen.getByLabelText("Camera"), "ask");

        await waitFor(() => expect(saved).toEqual({ [WIDGET]: { microphone: true } }));
        expect(screen.getByRole("button", { name: WIDGET_HOST })).toBeInTheDocument();
    });

    it("resets an origin's answers, removing it from the list", async () => {
        saved = { [WIDGET]: { camera: true, microphone: false } };
        render(<WidgetMediaPermissionsSettings />);

        await expand(WIDGET_HOST);
        await userEvent.click(screen.getByRole("button", { name: "Reset permissions" }));

        await waitFor(() => expect(screen.queryByRole("button", { name: WIDGET_HOST })).not.toBeInTheDocument());
        expect(saved).toEqual({});
    });
});
