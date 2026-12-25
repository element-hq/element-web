/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from "vitest";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { mkMessage, tearDownAfterTest } from "test-utils";

import { MultiSelect, MultiSelectAction } from "../../../models/MultiSelect";
import { SelectionBarViewModel } from "./SelectionBarViewModel";

const roomId = "!room:example.org";
const user = "@alice:example.org";

describe("SelectionBarViewModel", () => {
    let instance: MultiSelect;
    let events: MatrixEvent[];

    beforeEach(() => {
        events = Array.from({ length: 3 }, (_, i) => mkMessage({ event: true, room: roomId, user, ts: i }));
        instance = MultiSelect.create();
        instance.start({
            action: MultiSelectAction.Forward,
            compareEvents: (a, b) => a.getTs() - b.getTs(),
            initialEvent: events[0],
        });
    });

    it("starts with the selection's count", () => {
        const vm = tearDownAfterTest(new SelectionBarViewModel({ instance }));
        expect(vm.getSnapshot()).toEqual({ count: 1 });
    });

    it("updates the count when messages are selected and deselected", () => {
        const vm = tearDownAfterTest(new SelectionBarViewModel({ instance }));

        instance.select(events[1]);
        instance.select(events[2]);
        expect(vm.getSnapshot().count).toBe(3);

        instance.unselect(events[1].getId()!);
        expect(vm.getSnapshot().count).toBe(2);
    });

    it("counts down to 0 when everything is deselected", () => {
        const vm = tearDownAfterTest(new SelectionBarViewModel({ instance }));

        instance.unselect(events[0].getId()!);
        expect(vm.getSnapshot()).toEqual({ count: 0 });
    });

    it("stops the selection on Cancel", () => {
        const vm = tearDownAfterTest(new SelectionBarViewModel({ instance }));

        vm.onCancelClick();
        expect(instance.isActive).toBe(false);
    });

    it("keeps the selection on Forward", () => {
        const vm = tearDownAfterTest(new SelectionBarViewModel({ instance }));

        vm.onForwardClick();
        expect(instance.isActive).toBe(true);
        expect(instance.count).toBe(1);
    });

    it("stops listening once disposed", () => {
        const vm = new SelectionBarViewModel({ instance });
        vm.dispose();

        instance.select(events[1]);
        expect(vm.getSnapshot().count).toBe(1);
    });
});
