/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import { MatrixEvent } from "matrix-js-sdk/src/matrix";
import { GalleryBodyViewLayout } from "@element-hq/web-shared-components";
import { tearDownAfterTest } from "test-utils/teardown";

import { GalleryBodyViewModel } from "./GalleryBodyViewModel";

const item = (itemtype: string): Record<string, unknown> => ({ itemtype, body: "item", url: "mxc://server/item" });

function mkGallery(itemtypes: unknown): MatrixEvent {
    return new MatrixEvent({
        type: "m.room.message",
        event_id: "$gallery",
        room_id: "!room:server",
        sender: "@alice:server",
        content: { msgtype: "dm.filament.gallery", body: "", itemtypes },
    });
}

describe("GalleryBodyViewModel", () => {
    it("shows images and videos as a grid", () => {
        const vm = tearDownAfterTest(
            new GalleryBodyViewModel({ mxEvent: mkGallery([item("m.image"), item("m.video"), item("m.image")]) }),
        );

        expect(vm.getSnapshot()).toEqual({
            layout: GalleryBodyViewLayout.GRID,
            itemCount: 3,
            expanded: false,
            collapsible: true,
        });
    });

    it.each(["m.audio", "m.file", "org.example.unknown"])("shows a gallery with a %s item as a list", (itemtype) => {
        const vm = tearDownAfterTest(
            new GalleryBodyViewModel({ mxEvent: mkGallery([item("m.image"), item(itemtype)]) }),
        );

        expect(vm.getSnapshot()).toEqual({
            layout: GalleryBodyViewLayout.LIST,
            itemCount: 2,
            expanded: false,
            collapsible: true,
        });
    });

    it("has no items when the content has no list of items", () => {
        const vm = tearDownAfterTest(new GalleryBodyViewModel({ mxEvent: mkGallery(undefined) }));

        expect(vm.getSnapshot().itemCount).toBe(0);
    });

    it("updates when the event changes", () => {
        const vm = tearDownAfterTest(new GalleryBodyViewModel({ mxEvent: mkGallery([item("m.image")]) }));
        const listener = vi.fn();
        vm.subscribe(listener);

        vm.setEvent(mkGallery([item("m.image")]));
        expect(listener).not.toHaveBeenCalled();

        vm.setEvent(mkGallery([item("m.image"), item("m.file")]));
        expect(listener).toHaveBeenCalledTimes(1);
        expect(vm.getSnapshot()).toEqual({
            layout: GalleryBodyViewLayout.LIST,
            itemCount: 2,
            expanded: false,
            collapsible: true,
        });
    });

    it("shows every item once expanded, or from the start when asked to", () => {
        const items = Array.from({ length: 8 }, () => item("m.image"));
        const vm = tearDownAfterTest(new GalleryBodyViewModel({ mxEvent: mkGallery(items) }));
        expect(vm.getSnapshot().expanded).toBe(false);

        vm.expand();
        expect(vm.getSnapshot().expanded).toBe(true);
        // Stays expanded when the event updates
        vm.setEvent(mkGallery(items));
        expect(vm.getSnapshot().expanded).toBe(true);

        const exported = tearDownAfterTest(new GalleryBodyViewModel({ mxEvent: mkGallery(items), expanded: true }));
        expect(exported.getSnapshot().expanded).toBe(true);
        // Shown expanded from the start, so it offers no way to collapse it
        expect(exported.getSnapshot().collapsible).toBe(false);
    });

    it("shows only the first few items again once collapsed", () => {
        const items = Array.from({ length: 8 }, () => item("m.image"));
        const vm = tearDownAfterTest(new GalleryBodyViewModel({ mxEvent: mkGallery(items) }));
        const listener = vi.fn();
        vm.subscribe(listener);

        vm.expand();
        vm.collapse();
        expect(listener).toHaveBeenCalledTimes(2);
        expect(vm.getSnapshot()).toEqual({
            layout: GalleryBodyViewLayout.GRID,
            itemCount: 8,
            expanded: false,
            collapsible: true,
        });

        // Can be expanded again
        vm.expand();
        expect(vm.getSnapshot().expanded).toBe(true);
    });
});
