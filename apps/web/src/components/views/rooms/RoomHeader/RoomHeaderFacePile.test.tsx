/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { clientAndSDKContextRenderOptions, mkRoomMember, stubClient } from "test-utils";

import { RoomHeaderFacePile } from "./RoomHeaderFacePile";
import { SDKContextClass } from "../../../../contexts/SDKContextClass";
import { CurrentRightPanelPhaseContext } from "../../../../contexts/CurrentRightPanelPhaseContext";
import { RightPanelPhases } from "../../../../stores/right-panel/RightPanelStorePhases";

describe("RoomHeaderFacePile", () => {
    const members = ["@a:m.org", "@b:m.org", "@c:m.org", "@d:m.org"].map((id) => mkRoomMember("!room:m.org", id));

    function renderFacePile(currentPhase: RightPanelPhases | null, memberCount = 4): ReturnType<typeof render> {
        const cli = stubClient();
        return render(
            <CurrentRightPanelPhaseContext.Provider value={{ currentPhase, isPanelOpen: !!currentPhase }}>
                <RoomHeaderFacePile members={members} memberCount={memberCount} />
            </CurrentRightPanelPhaseContext.Provider>,
            clientAndSDKContextRenderOptions(cli, SDKContextClass.instance),
        );
    }

    it("shows up to three members and the member count", () => {
        renderFacePile(null, 1234);
        const button = screen.getByLabelText("1234 members");
        expect(button).toHaveRole("button");
        expect(button).toHaveTextContent("1.2K");
        expect(screen.getAllByRole("img")).toHaveLength(3);
    });

    it("toggles the member list when clicked", async () => {
        const showOrHidePhase = vi.spyOn(SDKContextClass.instance.rightPanelStore, "showOrHidePhase");
        renderFacePile(null);
        await userEvent.click(screen.getByLabelText("4 members"));
        expect(showOrHidePhase).toHaveBeenCalledWith(RightPanelPhases.MemberList);
    });

    it.each([
        [RightPanelPhases.MemberList, "true"],
        [RightPanelPhases.RoomSummary, "false"],
        [null, "false"],
    ])("is pressed only while the member list is open (%s)", (phase, pressed) => {
        renderFacePile(phase);
        expect(screen.getByTestId("face-pile")).toHaveAttribute("aria-pressed", pressed);
    });
});
