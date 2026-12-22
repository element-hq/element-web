/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { type JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { mkMessage } from "test-utils";

import { SelectionBarOrComposer } from "./SelectionBarOrComposer";
import { MultiSelectContext } from "../../../contexts/MultiSelectContext";
import { MultiSelect, MultiSelectAction } from "../../../models/MultiSelect";
import Modal, { type ComponentType, type IHandle } from "../../../Modal";

const roomId = "!room:example.org";
const user = "@alice:example.org";

function startSelection(events: MatrixEvent[]): MultiSelect {
    const instance = MultiSelect.create();
    instance.start({
        action: MultiSelectAction.Forward,
        compareEvents: (a, b) => a.getTs() - b.getTs(),
        initialEvent: events[0],
    });
    return instance;
}

function Area({ instance }: { instance: MultiSelect | null }): JSX.Element {
    return (
        <MultiSelectContext.Provider value={{ instance, startSelection: vi.fn() }}>
            <SelectionBarOrComposer>
                <div>Composer</div>
            </SelectionBarOrComposer>
        </MultiSelectContext.Provider>
    );
}

/** Check the bar's count. The word "selected" is in its own element, so match the text around it. */
function expectCount(count: string): void {
    expect(screen.getByText("selected").parentElement).toHaveTextContent(`${count} selected`);
}

describe("SelectionBarOrComposer", () => {
    const events = Array.from({ length: 3 }, (_, i) => mkMessage({ event: true, room: roomId, user, ts: i }));

    it("shows the composer when there is no multi-select context", () => {
        render(
            <SelectionBarOrComposer>
                <div>Composer</div>
            </SelectionBarOrComposer>,
        );
        expect(screen.getByText("Composer")).toBeInTheDocument();
    });

    it("shows the composer while the timeline isn't selecting", () => {
        render(<Area instance={null} />);
        expect(screen.getByText("Composer")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Forward" })).not.toBeInTheDocument();
    });

    it("shows the selection bar in place of the composer while selecting", () => {
        render(<Area instance={startSelection(events)} />);
        expect(screen.queryByText("Composer")).not.toBeInTheDocument();
        expectCount("1");
        expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();
    });

    it("updates the count as messages are selected", () => {
        const instance = startSelection(events);
        render(<Area instance={instance} />);

        act(() => {
            instance.select(events[1]);
        });
        expectCount("2");
    });

    it("shows that the messages were forwarded once the composer is back", async () => {
        vi.spyOn(Modal, "createDialog").mockReturnValue({
            finished: Promise.resolve([["!one:example.org", "!two:example.org"]]),
            close: vi.fn(),
        } as unknown as IHandle<ComponentType>);
        const instance = startSelection(events);
        const { rerender } = render(<Area instance={instance} />);

        await userEvent.click(screen.getByRole("button", { name: "Forward" }));
        await vi.waitFor(() => expect(instance.isActive).toBe(false));
        // The provider drops the instance once it stops.
        rerender(<Area instance={null} />);

        expect(screen.getByText("Composer")).toBeInTheDocument();
        expect(screen.getByText("Messages forwarded")).toBeInTheDocument();
    });
});
