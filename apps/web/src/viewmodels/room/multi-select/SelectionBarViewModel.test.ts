/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { mkMessage, stubClient, tearDownAfterTest } from "test-utils";

import { MULTI_SELECT_EVENT_LIMIT, MultiSelect, MultiSelectAction } from "../../../models/MultiSelect";
import { SelectionBarViewModel } from "./SelectionBarViewModel";
import { TimedToastViewModel } from "../../toast/TimedToastViewModel";
import Modal, { type ComponentType, type IHandle } from "../../../Modal";
import dis from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { TimelineRenderingType } from "../../../contexts/RoomContext";
import { ForwardMessagesDialog } from "../../../components/views/dialogs/ForwardMessagesDialog";

const roomId = "!room:example.org";
const user = "@alice:example.org";

describe("SelectionBarViewModel", () => {
    let instance: MultiSelect;
    let events: MatrixEvent[];
    let matrixClient: MatrixClient;
    let forwardedToastViewModel: TimedToastViewModel;

    /** A bar for {@link instance}, in a thread so that the composer it focuses is easy to tell apart. */
    const createVm = (): SelectionBarViewModel =>
        new SelectionBarViewModel({
            instance,
            matrixClient,
            forwardedToastViewModel,
            timelineRenderingType: TimelineRenderingType.Thread,
        });

    beforeEach(() => {
        matrixClient = stubClient();
        forwardedToastViewModel = tearDownAfterTest(new TimedToastViewModel());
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
        const vm = tearDownAfterTest(createVm());
        expect(vm.getSnapshot().count).toBe(1);
    });

    it("updates the count when messages are selected and deselected", () => {
        const vm = tearDownAfterTest(createVm());

        instance.select(events[1]);
        instance.select(events[2]);
        expect(vm.getSnapshot().count).toBe(3);

        instance.unselect(events[1].getId()!);
        expect(vm.getSnapshot().count).toBe(2);
    });

    it("counts down to 0 when everything is deselected", () => {
        const vm = tearDownAfterTest(createVm());

        instance.unselect(events[0].getId()!);
        expect(vm.getSnapshot().count).toBe(0);
    });

    it("stops the selection on Cancel", () => {
        const vm = tearDownAfterTest(createVm());

        vm.onCancelClick();
        expect(instance.isActive).toBe(false);
    });

    describe("Forward", () => {
        /** Make the forward dialog close with these chats, or undefined for Cancel. */
        const closeDialogWith = (roomIds: string[] | undefined): ReturnType<typeof vi.spyOn> =>
            vi.spyOn(Modal, "createDialog").mockReturnValue({
                finished: Promise.resolve([roomIds]),
                close: vi.fn(),
            } as unknown as IHandle<ComponentType>);

        afterEach(() => {
            vi.restoreAllMocks();
        });

        it("opens the forward dialog with the selected messages, in order", () => {
            const createDialog = closeDialogWith(undefined);
            instance.select(events[2]);
            instance.select(events[1]);
            const vm = tearDownAfterTest(createVm());

            vm.onForwardClick();

            expect(createDialog).toHaveBeenCalledWith(ForwardMessagesDialog, {
                matrixClient,
                events: [events[0], events[1], events[2]],
                sourceRoomId: roomId,
            });
        });

        it("does not open the dialog when nothing is selected", () => {
            const createDialog = closeDialogWith(undefined);
            instance.unselect(events[0].getId()!);
            const vm = tearDownAfterTest(createVm());

            vm.onForwardClick();

            expect(createDialog).not.toHaveBeenCalled();
        });

        it("keeps the selection when the dialog is cancelled", async () => {
            closeDialogWith(undefined);
            const dispatch = vi.spyOn(dis, "dispatch");
            const vm = tearDownAfterTest(createVm());

            vm.onForwardClick();
            await Promise.resolve();

            expect(instance.isActive).toBe(true);
            expect(instance.count).toBe(1);
            expect(dispatch).not.toHaveBeenCalled();
        });

        it("stops the selection and opens the chat when forwarded to one chat", async () => {
            closeDialogWith(["!other:example.org"]);
            const dispatch = vi.spyOn(dis, "dispatch");
            const show = vi.spyOn(forwardedToastViewModel, "show");
            const vm = tearDownAfterTest(createVm());

            vm.onForwardClick();
            await vi.waitFor(() => expect(instance.isActive).toBe(false));

            expect(dispatch).toHaveBeenCalledWith(
                expect.objectContaining({ action: Action.ViewRoom, room_id: "!other:example.org" }),
            );
            expect(show).not.toHaveBeenCalled();
        });

        it("stops the selection, shows the toast and focuses the composer when forwarded to several chats", async () => {
            closeDialogWith(["!one:example.org", "!two:example.org"]);
            const dispatch = vi.spyOn(dis, "dispatch");
            const show = vi.spyOn(forwardedToastViewModel, "show");
            const vm = tearDownAfterTest(createVm());

            vm.onForwardClick();
            await vi.waitFor(() => expect(instance.isActive).toBe(false));

            expect(show).toHaveBeenCalledExactlyOnceWith("Messages forwarded");
            expect(dispatch).toHaveBeenCalledWith({
                action: Action.FocusSendMessageComposer,
                context: TimelineRenderingType.Thread,
            });
            expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ action: Action.ViewRoom }));
        });
    });

    it("stops listening once disposed", () => {
        const vm = createVm();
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
            const vm = tearDownAfterTest(createVm());
            const show = vi.spyOn(toastOf(vm), "show");

            goOverLimit();
            expect(show).toHaveBeenCalledExactlyOnceWith("Maximum messages selected");
        });

        it("keeps the same toast when the count changes", () => {
            const vm = tearDownAfterTest(createVm());
            const toast = vm.getSnapshot().timedToastViewModel;

            instance.select(events[1]);
            expect(vm.getSnapshot().timedToastViewModel).toBe(toast);
        });

        it("disposes the toast along with the bar", () => {
            const vm = createVm();
            const toast = toastOf(vm);

            vm.dispose();
            expect(toast.isDisposed).toBe(true);
        });
    });
});
