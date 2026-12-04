/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React from "react";
import { render, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { test, describe, beforeEach, expect, vi, afterEach } from "vitest";
import { getMockClientWithEventEmitter, getRoomContext, mkRoom, mockClientMethodsUser } from "test-utils";
import type { I18nApi } from "@element-hq/element-web-module-api";

import { MessageComposerUrlPreviewWrapper } from "./MessageComposerUrlPreview";
import type { ModuleApi } from "../../../modules/Api";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import { ScopedRoomContextProvider } from "../../../contexts/ScopedRoomContext";
import type { MatrixClient } from "matrix-js-sdk/src/matrix";
import { CustomComponentsApi } from "../../../modules/customComponentApi";
import {
    DEBOUNCE_REQUEST_TIMEOUT_MS,
    MessageComposerUrlPreviewViewModel,
    type MessageComposerUrlPreviewViewModelProps,
} from "../../../viewmodels/composer/MessageComposerUrlPreviewViewModel";
import SettingsStore from "../../../settings/SettingsStore";
import { UrlPreviewApi } from "../../../modules/UrlPreviewApi";
import dis from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { TimelineRenderingType } from "../../../contexts/RoomContext";
import { SettingLevel } from "../../../settings/SettingLevel";

// @vitest-environment happy-dom

const BASIC_PREVIEW_OGDATA = {
    "og:title": "This is an example!",
    "og:description": "This is a description",
    "og:type": "document",
    "og:url": "https://example.org",
    "og:site_name": "Example.org",
};

function getUrlPreviewVm(client: MatrixClient, content?: string): MessageComposerUrlPreviewViewModel {
    const props: MessageComposerUrlPreviewViewModelProps = {
        client,
        visible: true,
        showTooltips: false,
        moduleUrlPreviewApi: new UrlPreviewApi(),
    };

    if (content !== undefined) {
        props.content = content;
    }

    const vm = new MessageComposerUrlPreviewViewModel(props);
    if (content !== undefined) {
        // Mirror how MessageComposer drives the view model so previews are actually computed.
        vm.updateWithText({ content, debounced: false });
    }
    return vm;
}

describe("MessageComposerUrlPreview", () => {
    let client: MatrixClient;
    let originalMxModuleApi: ModuleApi;
    beforeEach(() => {
        originalMxModuleApi = window.mxModuleApi;
        window.mxModuleApi = {
            i18n: {} as I18nApi,
        } as ModuleApi;
        client = getMockClientWithEventEmitter({
            ...mockClientMethodsUser(),
            getUrlPreview: vi.fn().mockResolvedValue(BASIC_PREVIEW_OGDATA),
        });

        const realGetValue = SettingsStore.getValue;
        vi.spyOn(SettingsStore, "getValue").mockImplementation(
            (settingsName, roomId, excludeDefault) =>
                settingsName !== "composerUrlPreviewCollapsed" && realGetValue(settingsName, roomId, excludeDefault),
        );
    });
    afterEach(() => {
        window.mxModuleApi = originalMxModuleApi;
        vi.restoreAllMocks();
    });

    function wrapComponent(component: Parameters<typeof render>[0]): ReturnType<typeof render> {
        return render(component, {
            wrapper: ({ children }) => (
                <MatrixClientContext.Provider value={client}>
                    <ScopedRoomContextProvider
                        roomId="!foo:bar"
                        {...getRoomContext(mkRoom(client, "!foo:bar"), { showUrlPreview: true })}
                    >
                        {children}
                    </ScopedRoomContextProvider>
                </MatrixClientContext.Provider>
            ),
        });
    }

    test("to be empty without a link to preview", () => {
        const { container } = wrapComponent(
            <MessageComposerUrlPreviewWrapper urlPreviewVm={getUrlPreviewVm(client, "Test a string")} />,
        );
        expect(container).toMatchInlineSnapshot(`<div />`);
    });
    test("to contain a link when there is a URL", async () => {
        const { getByText } = wrapComponent(
            <MessageComposerUrlPreviewWrapper urlPreviewVm={getUrlPreviewVm(client, "https://example.org")} />,
        );
        await waitFor(
            () => {
                expect(getByText("This is an example!")).toBeDefined();
            },
            { timeout: DEBOUNCE_REQUEST_TIMEOUT_MS },
        );
    });
    test("to remove a preview with its close button", async () => {
        const { getByText, getByRole, queryByText } = wrapComponent(
            <MessageComposerUrlPreviewWrapper urlPreviewVm={getUrlPreviewVm(client, "https://example.org")} />,
        );
        await waitFor(() => {
            expect(getByText("This is an example!")).toBeDefined();
        });
        expect(getByRole("button", { name: "Clear all" })).toBeDefined();

        await userEvent.click(getByRole("button", { name: "Remove preview for This is an example!" }));

        expect(queryByText("This is an example!")).toBeNull();
    });
    test("to focus the composer after the last preview is removed with the keyboard", async () => {
        const dispatchSpy = vi.spyOn(dis, "dispatch");
        const { getByText, getByRole } = wrapComponent(
            <MessageComposerUrlPreviewWrapper urlPreviewVm={getUrlPreviewVm(client, "https://example.org")} />,
        );
        await waitFor(() => {
            expect(getByText("This is an example!")).toBeDefined();
        });

        getByRole("button", { name: "Remove preview for This is an example!" }).focus();
        await userEvent.keyboard("{Enter}");

        expect(dispatchSpy).toHaveBeenCalledWith({
            action: Action.FocusAComposer,
            context: TimelineRenderingType.Room,
        });
    });
    test("to save the collapsed state when the previews are collapsed", async () => {
        const setValueSpy = vi.spyOn(SettingsStore, "setValue").mockResolvedValue();
        const { getByText, getByRole } = wrapComponent(
            <MessageComposerUrlPreviewWrapper urlPreviewVm={getUrlPreviewVm(client, "https://example.org")} />,
        );
        await waitFor(() => {
            expect(getByText("This is an example!")).toBeDefined();
        });

        await userEvent.click(getByRole("button", { name: "Collapse URL previews" }));

        expect(setValueSpy).toHaveBeenCalledWith("composerUrlPreviewCollapsed", null, SettingLevel.DEVICE, true);
    });
    test("to allow overriding with a module component", async () => {
        const modApi = {
            customComponents: new CustomComponentsApi(),
        } as ModuleApi;
        modApi.customComponents.registerComposerPreview(
            () => true,
            () => <strong>Fake preview</strong>,
        );
        const { getByText } = wrapComponent(
            <MessageComposerUrlPreviewWrapper
                moduleApi={modApi}
                urlPreviewVm={getUrlPreviewVm(client, "https://example.org")}
            />,
        );
        await waitFor(
            () => {
                expect(getByText("Fake preview")).toBeDefined();
            },
            { timeout: DEBOUNCE_REQUEST_TIMEOUT_MS },
        );
    });
    test("to reset module component override when filter function does not match", async () => {
        const modApi = {
            customComponents: new CustomComponentsApi(),
        } as ModuleApi;
        modApi.customComponents.registerComposerPreview(
            (text) => text === "show-fake-preview",
            () => <strong>Fake preview</strong>,
        );
        const { container, getByText, queryByText, rerender } = wrapComponent(
            <MessageComposerUrlPreviewWrapper
                urlPreviewVm={getUrlPreviewVm(client, "show-fake-preview")}
                moduleApi={modApi}
            />,
        );
        await waitFor(() => {
            expect(getByText("Fake preview")).toBeDefined();
        });
        rerender(
            <MessageComposerUrlPreviewWrapper
                urlPreviewVm={getUrlPreviewVm(client, "no-longer-matching")}
                moduleApi={modApi}
            />,
        );
        await waitFor(() => {
            expect(queryByText("Fake preview")).toBeNull();
        });
        expect(container).toMatchInlineSnapshot(`<div />`);
    });
});
