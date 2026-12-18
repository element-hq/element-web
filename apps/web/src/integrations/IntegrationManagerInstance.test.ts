/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// jsdom, as happy-dom gives iframes no window
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "test-utils-rtl";
import { flushPromises, stubClient } from "test-utils";
import { type Room } from "matrix-js-sdk/src/matrix";
import type { I18nApi } from "@element-hq/web-shared-components";

import { IntegrationManagerInstance, Kind } from "./IntegrationManagerInstance";
import Modal from "../Modal";
import { type ModuleApi } from "../modules/Api";
import SettingsStore from "../settings/SettingsStore";
import type ScalarAuthClient from "../ScalarAuthClient";
import { TermsNotSignedError } from "../Terms";
import QuestionDialog from "../components/views/dialogs/QuestionDialog";
import defaultDispatcher from "../dispatcher/dispatcher";
import * as ScalarMessaging from "../ScalarMessaging";

vi.mock("../ScalarMessaging", () => ({
    startListening: vi.fn(),
    stopListening: vi.fn(),
}));

const UI_URL = "https://integrations.example.org/manager/";

function makeRoom(roomId: string): Room {
    return { roomId } as unknown as Room;
}

/** Find the integration manager's iframe, once the dialog has rendered it. */
function findManagerIframe(): Promise<HTMLIFrameElement> {
    return screen.findByTitle("Integration manager") as Promise<HTMLIFrameElement>;
}

/**
 * Forget the calls made so far. In development, React's StrictMode detaches and re-attaches refs on mount, so the
 * manager registers itself twice when shown.
 */
function clearScalarMessagingMocks(): void {
    vi.mocked(ScalarMessaging.startListening).mockClear();
    vi.mocked(ScalarMessaging.stopListening).mockClear();
}

/** Open a dialog which is not the static modal, and wait until it is shown. */
async function openQuestionDialog(
    title: string,
): Promise<ReturnType<typeof Modal.createDialog<typeof QuestionDialog>>> {
    const handle = Modal.createDialog(QuestionDialog, { title, button: "OK" });
    await screen.findByText(title);
    return handle;
}

describe("IntegrationManagerInstance", () => {
    let originalMxModuleApi: ModuleApi;
    let scalarClient: Record<string, ReturnType<typeof vi.fn>>;
    let manager: IntegrationManagerInstance;

    beforeEach(() => {
        stubClient();
        // Required for the i18n context around dialogs to work.
        originalMxModuleApi = window.mxModuleApi;
        window.mxModuleApi = { i18n: {} as I18nApi } as ModuleApi;

        const originalGetValue = SettingsStore.getValue;
        vi.spyOn(SettingsStore, "getValue").mockImplementation((setting, ...args) =>
            setting === "integrationProvisioning" ? true : originalGetValue(setting, ...args),
        );

        scalarClient = {
            setTermsInteractionCallback: vi.fn(),
            connect: vi.fn().mockResolvedValue(undefined),
            hasCredentials: vi.fn().mockReturnValue(true),
            getScalarInterfaceUrlForRoom: vi.fn((room: Room) => `${UI_URL}?room_id=${room.roomId}`),
        };
        manager = new IntegrationManagerInstance(Kind.Account, "https://integrations.example.org/api", UI_URL);
        vi.spyOn(manager, "getScalarClient").mockReturnValue(scalarClient as unknown as ScalarAuthClient);
    });

    afterEach(async () => {
        Modal.forceCloseAllModals();
        await flushPromises();
        window.mxModuleApi = originalMxModuleApi;
        vi.restoreAllMocks();
        clearScalarMessagingMocks();
    });

    it("should keep the manager mounted and handling requests while a dialog is shown on top of it", async () => {
        await manager.open(makeRoom("!room:example.org"));
        const iframe = await findManagerIframe();
        const managerWindow = iframe.contentWindow;
        expect(ScalarMessaging.startListening).toHaveBeenLastCalledWith({
            window: managerWindow,
            origin: "https://integrations.example.org",
            roomId: "!room:example.org",
        });
        clearScalarMessagingMocks();

        // As the invite confirmation does
        const { close, finished } = await openQuestionDialog("Confirm the invite");
        expect(screen.getByTitle("Integration manager")).toBe(iframe);
        expect(iframe.isConnected).toBe(true);
        expect(iframe.contentWindow).toBe(managerWindow);

        close(true);
        await expect(finished).resolves.toEqual([true]);
        await waitFor(() => expect(screen.queryByText("Confirm the invite")).not.toBeInTheDocument());
        expect(screen.getByTitle("Integration manager")).toBe(iframe);

        expect(ScalarMessaging.stopListening).not.toHaveBeenCalled();
        expect(ScalarMessaging.startListening).not.toHaveBeenCalled();
    });

    it("should close only the dialog on top when its background is clicked or Escape is pressed", async () => {
        await manager.open(makeRoom("!room:example.org"));
        const iframe = await findManagerIframe();
        clearScalarMessagingMocks();

        const first = await openQuestionDialog("First dialog");
        // The background of the dialog on top covers the manager's
        const backgrounds = screen.getAllByTestId("dialog-background");
        fireEvent.click(backgrounds[backgrounds.length - 1]);
        await expect(first.finished).resolves.toEqual([]);

        const second = await openQuestionDialog("Second dialog");
        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
        await expect(second.finished).resolves.toEqual([]);

        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(screen.getByTitle("Integration manager")).toBe(iframe);
        expect(Modal.hasDialogs()).toBe(true);
        expect(ScalarMessaging.stopListening).not.toHaveBeenCalled();
        expect(ScalarMessaging.startListening).not.toHaveBeenCalled();
    });

    it("should close when its background is clicked", async () => {
        await manager.open(makeRoom("!room:example.org"));
        const iframe = await findManagerIframe();
        const managerWindow = iframe.contentWindow;

        fireEvent.click(screen.getByTestId("dialog-background"));
        await waitFor(() => expect(iframe).not.toBeInTheDocument());
        expect(Modal.hasDialogs()).toBe(false);
        expect(ScalarMessaging.stopListening).toHaveBeenCalledWith(managerWindow);
    });

    it("should close, along with the dialog on top, when the manager asks to close", async () => {
        await manager.open(makeRoom("!room:example.org"));
        const iframe = await findManagerIframe();
        const { finished } = await openQuestionDialog("Confirm the invite");

        defaultDispatcher.dispatch({ action: "close_scalar" }, true);

        // The dialog on top is settled as dismissed, so that whoever opened it is not left waiting
        await expect(finished).resolves.toEqual([]);
        await waitFor(() => expect(iframe).not.toBeInTheDocument());
        expect(screen.queryByText("Confirm the invite")).not.toBeInTheDocument();
        expect(Modal.hasDialogs()).toBe(false);
    });

    it("should replace a manager which is already open", async () => {
        await manager.open(makeRoom("!room1:example.org"));
        const firstIframe = await findManagerIframe();

        await manager.open(makeRoom("!room2:example.org"));
        await waitFor(() => expect(firstIframe).not.toBeInTheDocument());
        const secondIframe = await findManagerIframe();

        expect(screen.getAllByTitle("Integration manager")).toHaveLength(1);
        expect(secondIframe.src).toBe(`${UI_URL}?room_id=!room2:example.org`);
        expect(ScalarMessaging.startListening).toHaveBeenLastCalledWith(
            expect.objectContaining({ roomId: "!room2:example.org" }),
        );
        expect(Modal.hasDialogs()).toBe(true);
    });

    it("should take the place of another static modal", async () => {
        Modal.createDialog(QuestionDialog, { title: "Settings", button: "OK" }, undefined, false, true);
        await screen.findByText("Settings");

        await manager.open(makeRoom("!room:example.org"));
        const iframe = await findManagerIframe();

        // The manager is the static modal now, so it stays mounted under a dialog shown on top of it
        expect(screen.queryByText("Settings")).not.toBeInTheDocument();
        await openQuestionDialog("Confirm the invite");
        expect(screen.getByTitle("Integration manager")).toBe(iframe);
    });

    it("should close the loading dialog if the terms are not agreed to", async () => {
        scalarClient.connect.mockRejectedValue(new TermsNotSignedError());

        await manager.open(makeRoom("!room:example.org"));

        await flushPromises();
        expect(Modal.hasDialogs()).toBe(false);
        expect(screen.queryByTitle("Integration manager")).not.toBeInTheDocument();
    });

    it("should show an error if it cannot connect", async () => {
        scalarClient.connect.mockRejectedValue(new Error("Network error"));

        await manager.open(makeRoom("!room:example.org"));

        await screen.findByText("Cannot connect to integration manager");
        expect(Modal.hasDialogs()).toBe(true);
        expect(ScalarMessaging.startListening).not.toHaveBeenCalled();
    });
});
