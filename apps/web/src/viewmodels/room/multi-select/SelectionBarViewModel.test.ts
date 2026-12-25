/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { mkMessage, tearDownAfterTest } from "test-utils";

import { MULTI_SELECT_EVENT_LIMIT, MultiSelect, MultiSelectAction } from "../../../models/MultiSelect";
import { SelectionBarViewModel } from "./SelectionBarViewModel";
import { TimedToastViewModel } from "../../toast/TimedToastViewModel";

const roomId = "!room:example.org";
const user = "@alice:example.org";

describe("SelectionBarViewModel", () => {
    let instance: MultiSelect;
    let events: MatrixEvent[];

    beforeEach(() => {
        events = Array.from({ length: MULTI_SELECT_EVENT_LIMIT + 1 }, (_, i) =>
            mkMessage({ event: true, room: roomId, user, ts: i }),
        );
        instance = MultiSelect.create();
        instance.start({
            action: MultiSelectAction.Forward,
            compareEvents: (a, b) => a.getTs() - b.getTs(),
            initialEvent: events[0],
        });
    });

    it("starts with the selection's count", () => {
        const vm = tearDownAfterTest(new SelectionBarViewModel({ instance }));
        expect(vm.getSnapshot().count).toBe(1);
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
        expect(vm.getSnapshot().count).toBe(0);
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

    describe("limit toast", () => {
        /** Select up to the limit, then try one more. */
        const goOverLimit = (): void => {
            events.slice(1, MULTI_SELECT_EVENT_LIMIT).forEach((event) => instance.select(event));
            instance.select(events[MULTI_SELECT_EVENT_LIMIT]);
        };

        /** The bar's toast. The snapshot gives it the view's type, but the bar always creates this class. */
        const toastOf = (vm: SelectionBarViewModel): TimedToastViewModel =>
            vm.getSnapshot().timedToastViewModel as TimedToastViewModel;

        it("shows the limit message when a message is refused because of the limit", () => {
            const vm = tearDownAfterTest(new SelectionBarViewModel({ instance }));
            const show = vi.spyOn(toastOf(vm), "show");

            goOverLimit();
            expect(show).toHaveBeenCalledExactlyOnceWith("Maximum messages selected");
        });

        it("keeps the same toast when the count changes", () => {
            const vm = tearDownAfterTest(new SelectionBarViewModel({ instance }));
            const toast = vm.getSnapshot().timedToastViewModel;

            instance.select(events[1]);
            expect(vm.getSnapshot().timedToastViewModel).toBe(toast);
        });

        it("disposes the toast along with the bar", () => {
            const vm = new SelectionBarViewModel({ instance });
            const toast = toastOf(vm);

            vm.dispose();
            expect(toast.isDisposed).toBe(true);
        });
    });
});
