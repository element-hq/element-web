/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_TIMED_TOAST_DURATION_MS, TimedToastViewModel } from "./TimedToastViewModel";

describe("TimedToastViewModel", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("starts hidden", () => {
        const vm = new TimedToastViewModel();
        expect(vm.getSnapshot().isActive).toBe(false);
        vm.dispose();
    });

    it("shows the message for the given time, then hides", () => {
        const vm = new TimedToastViewModel();

        vm.show("Hello", 1000);
        expect(vm.getSnapshot()).toEqual({ message: "Hello", isActive: true });

        vi.advanceTimersByTime(999);
        expect(vm.getSnapshot().isActive).toBe(true);

        vi.advanceTimersByTime(1);
        expect(vm.getSnapshot().isActive).toBe(false);
        vm.dispose();
    });

    it("shows for the default time when no time is given", () => {
        const vm = new TimedToastViewModel();

        vm.show("Hello");
        vi.advanceTimersByTime(DEFAULT_TIMED_TOAST_DURATION_MS - 1);
        expect(vm.getSnapshot().isActive).toBe(true);

        vi.advanceTimersByTime(1);
        expect(vm.getSnapshot().isActive).toBe(false);
        vm.dispose();
    });

    it("keeps showing for the full time again when shown while showing", () => {
        const vm = new TimedToastViewModel();

        vm.show("Hello", 1000);
        vi.advanceTimersByTime(999);
        vm.show("Hello", 1000);

        vi.advanceTimersByTime(999);
        expect(vm.getSnapshot().isActive).toBe(true);

        vi.advanceTimersByTime(1);
        expect(vm.getSnapshot().isActive).toBe(false);
        vm.dispose();
    });

    it("replaces the message when shown with another while showing", () => {
        const vm = new TimedToastViewModel();

        vm.show("Hello", 1000);
        vm.show("Goodbye", 1000);
        expect(vm.getSnapshot()).toEqual({ message: "Goodbye", isActive: true });
        vm.dispose();
    });

    it("doesn't leave the timer running once disposed", () => {
        const vm = new TimedToastViewModel();

        vm.show("Hello", 1000);
        vm.dispose();
        expect(vi.getTimerCount()).toBe(0);
    });
});
