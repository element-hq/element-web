/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, type RenderResult, screen, within, waitFor } from "test-utils-rtl";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import userEvent from "@testing-library/user-event";
import { mkStubRoom, stubClient } from "test-utils";

import NotificationSettingsTab from "./NotificationSettingsTab";
import { MatrixClientPeg } from "../../../../../MatrixClientPeg";
import { EchoChamber } from "../../../../../stores/local-echo/EchoChamber";
import { type RoomEchoChamber } from "../../../../../stores/local-echo/RoomEchoChamber";
import SettingsStore from "../../../../../settings/SettingsStore";
import { SettingLevel } from "../../../../../settings/SettingLevel";
import Modal from "../../../../../Modal";
import ErrorDialog from "../../../dialogs/ErrorDialog";

describe("NotificationSettingsTab", () => {
    const roomId = "!room:example.com";
    let cli: MatrixClient;
    let roomProps: RoomEchoChamber;
    const renderTab = (): RenderResult => {
        return render(<NotificationSettingsTab roomId={roomId} closeSettingsFn={() => {}} />);
    };

    beforeEach(() => {
        stubClient();
        cli = MatrixClientPeg.safeGet();
        const room = mkStubRoom(roomId, "test room", cli);
        roomProps = EchoChamber.forRoom(room);
        NotificationSettingsTab.contextType = React.createContext<MatrixClient>(cli);
    });

    afterEach(() => {
        SettingsStore.reset();
    });

    it("should prevent »Settings« link click from bubbling up to radio buttons", async () => {
        const tab = renderTab();

        // settings link of mentions_only volume
        const settingsLink = within(tab.getByText("@mentions and replies only")).getByRole("button", {
            name: "settings",
        });
        if (!settingsLink) throw new Error("settings link does not exist.");

        await userEvent.click(settingsLink);

        expect(roomProps.notificationVolume).not.toBe("mentions_only");
    });

    it("should show the currently chosen custom notification sound", async () => {
        void SettingsStore.setValue("notificationSound", roomId, SettingLevel.ACCOUNT, {
            url: "mxc://server/custom-sound-123",
            name: "custom-sound-123",
        });
        renderTab();

        await expect(screen.findByText("custom-sound-123")).resolves.toBeVisible();
    });

    it("should show the currently chosen custom notification sound url if no name", async () => {
        void SettingsStore.setValue("notificationSound", roomId, SettingLevel.ACCOUNT, {
            url: "mxc://server/custom-sound-123",
        });
        renderTab();

        await expect(screen.findByText("http://this.is.a.url/server/custom-sound-123")).resolves.toBeVisible();
    });
    describe("saving a custom sound", () => {
        const file = new File(["sound"], "ping.mp3", { type: "audio/mpeg" });

        const pickFile = async (): Promise<void> => {
            await userEvent.upload(screen.getByLabelText("Upload custom sound"), file);
        };

        const isDisabled = (el: HTMLElement): boolean => el.getAttribute("aria-disabled") === "true";

        beforeEach(() => {
            vi.spyOn(SettingsStore, "setValue").mockResolvedValue(undefined);
            vi.spyOn(Modal, "createDialog").mockReturnValue({
                finished: new Promise(() => {}),
                close: vi.fn(),
            } as unknown as ReturnType<typeof Modal.createDialog>);
        });

        afterEach(() => {
            vi.restoreAllMocks();
        });

        it("should disable the buttons and not upload twice while saving", async () => {
            let resolveUpload!: (value: { content_uri: string }) => void;
            cli.uploadContent = vi.fn().mockReturnValue(
                new Promise((resolve) => {
                    resolveUpload = resolve;
                }),
            );
            renderTab();
            await pickFile();

            const save = screen.getByRole("button", { name: "Save" });
            const browse = screen.getByRole("button", { name: "Browse" });
            expect(isDisabled(save)).toBe(false);

            await userEvent.click(save);
            expect(isDisabled(save)).toBe(true);
            expect(isDisabled(browse)).toBe(true);

            await userEvent.click(save);
            expect(cli.uploadContent).toHaveBeenCalledTimes(1);

            resolveUpload({ content_uri: "mxc://server/ping" });
            await waitFor(() => expect(isDisabled(browse)).toBe(false));
            expect(Modal.createDialog).not.toHaveBeenCalled();
        });

        it("should show an error and re-enable the buttons when the upload fails", async () => {
            cli.uploadContent = vi.fn().mockRejectedValue(new Error("upload failed"));
            renderTab();
            await pickFile();

            const save = screen.getByRole("button", { name: "Save" });
            await userEvent.click(save);

            await waitFor(() =>
                expect(Modal.createDialog).toHaveBeenCalledWith(
                    ErrorDialog,
                    expect.objectContaining({
                        description:
                            "Unable to save the notification sound. The file may be too large or the upload may have failed.",
                    }),
                ),
            );
            await waitFor(() => expect(isDisabled(save)).toBe(false));
            expect(SettingsStore.setValue).not.toHaveBeenCalled();
        });
    });
});
