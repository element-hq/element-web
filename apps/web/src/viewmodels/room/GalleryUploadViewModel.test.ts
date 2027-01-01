/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GalleryUploadViewModel } from "./GalleryUploadViewModel";
import { MAX_GALLERY_SEND_ITEMS } from "../../utils/media/galleryContent";

describe("GalleryUploadViewModel", () => {
    const image = (name: string): File => new File([name], name, { type: "image/png" });
    const video = (name: string): File => new File([name], name, { type: "video/mp4" });

    beforeEach(() => {
        let count = 0;
        vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${count++}`);
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function createVm(
        files: File[],
        stripMetadata?: boolean,
        encrypted = false,
    ): [GalleryUploadViewModel, ReturnType<typeof vi.fn>] {
        const onFinished = vi.fn();
        return [
            new GalleryUploadViewModel({ files, otherFileCount: 2, stripMetadata, encrypted, onFinished }),
            onFinished,
        ];
    }

    it("previews each file", () => {
        const [vm] = createVm([image("a.png"), video("b.mp4")], true);

        expect(vm.getSnapshot()).toEqual({
            items: [
                { id: "0", name: "a.png", kind: "image", url: "blob:0" },
                { id: "1", name: "b.mp4", kind: "video", url: "blob:1" },
            ],
            caption: "",
            otherFileCount: 2,
            galleryCount: 1,
            stripMetadata: true,
        });
    });

    it("counts the galleries the items are sent as", () => {
        const files = Array.from({ length: MAX_GALLERY_SEND_ITEMS + 1 }, (_, i) => image(`${i}.png`));
        const [vm] = createVm(files);
        expect(vm.getSnapshot().galleryCount).toBe(2);

        vm.removeItem("0");
        expect(vm.getSnapshot().galleryCount).toBe(1);
    });

    it("counts fewer items to a gallery in an encrypted room", () => {
        const files = Array.from({ length: 55 }, (_, i) => image(`PXL_20261227_${153012345 + i}.jpg`));
        expect(createVm(files, undefined, false)[0].getSnapshot().galleryCount).toBe(1);
        expect(createVm(files, undefined, true)[0].getSnapshot().galleryCount).toBe(2);
    });

    it("counts the caption, which the first gallery carries", () => {
        const [vm] = createVm([image("a.png"), image("b.png")]);
        vm.setCaption("a".repeat(70_000));
        expect(vm.getSnapshot().galleryCount).toBe(2);
        vm.setCaption("Hello");
        expect(vm.getSnapshot().galleryCount).toBe(1);
    });

    it("removes an item and revokes its preview", () => {
        const files = [image("a.png"), image("b.png"), image("c.png")];
        const [vm, onFinished] = createVm(files);

        vm.removeItem("1");
        expect(vm.getSnapshot().items.map((item) => item.name)).toEqual(["a.png", "c.png"]);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");

        vm.send();
        expect(onFinished).toHaveBeenCalledWith({ files: [files[0], files[2]], caption: "", stripMetadata: undefined });
    });

    it("keeps the last item, and ignores unknown items", () => {
        const [vm] = createVm([image("a.png"), image("b.png")]);

        vm.removeItem("unknown");
        vm.removeItem("0");
        vm.removeItem("1");
        expect(vm.getSnapshot().items.map((item) => item.name)).toEqual(["b.png"]);
    });

    it("sends the caption and the choice about metadata", () => {
        const files = [image("a.png"), image("b.png")];
        const [vm, onFinished] = createVm(files, true);

        vm.setCaption("Hello");
        vm.setStripMetadata(false);
        expect(vm.getSnapshot()).toEqual(expect.objectContaining({ caption: "Hello", stripMetadata: false }));

        vm.send();
        expect(onFinished).toHaveBeenCalledWith({ files, caption: "Hello", stripMetadata: false });
    });

    it("goes back", () => {
        const [vm, onFinished] = createVm([image("a.png"), image("b.png")]);
        vm.back();
        expect(onFinished).toHaveBeenCalledWith("back");
    });

    it("revokes the previews when disposed", () => {
        const [vm] = createVm([image("a.png"), image("b.png")]);
        vm.removeItem("0");
        vi.mocked(URL.revokeObjectURL).mockClear();

        vm.dispose();
        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");
    });
});
