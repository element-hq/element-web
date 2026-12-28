/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { type JSX, useContext } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, render } from "test-utils-rtl";
import { type EventTimelineSet, type MatrixClient, type MatrixEvent, Room } from "matrix-js-sdk/src/matrix";
import { mkMessage, stubClient } from "test-utils";

import { MultiSelectContextProvider } from "./MultiSelectContextProvider";
import { MultiSelectContext, type MultiSelectContextValue } from "../../contexts/MultiSelectContext";
import { MultiSelect, MultiSelectAction } from "../../models/MultiSelect";
import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";

const roomId = "!room:example.org";
const user = "@alice:example.org";

describe("MultiSelectContextProvider", () => {
    let client: MatrixClient;
    let timelineSet: EventTimelineSet;
    let event: MatrixEvent;
    /** The latest context value each named consumer rendered with. */
    let seen: Record<string, MultiSelectContextValue | null>;

    function Consumer({ name }: { name: string }): JSX.Element {
        seen[name] = useContext(MultiSelectContext);
        return <></>;
    }

    interface ProviderOptions {
        timelineKey?: string;
        timelineSet?: EventTimelineSet;
        disabled?: boolean;
        name?: string;
    }

    function provider({ timelineKey = roomId, name = "main", ...props }: ProviderOptions = {}): JSX.Element {
        return (
            <MultiSelectContextProvider
                key={name}
                timelineKey={timelineKey}
                timelineSet={"timelineSet" in props ? props.timelineSet : timelineSet}
                disabled={props.disabled}
            >
                <Consumer name={name} />
            </MultiSelectContextProvider>
        );
    }

    const setFlag = (enabled: boolean): Promise<void> =>
        SettingsStore.setValue("feature_multi_select_forward", null, SettingLevel.DEVICE, enabled);

    beforeEach(async () => {
        client = stubClient();
        timelineSet = new Room(roomId, client, user).getUnfilteredTimelineSet();
        event = mkMessage({ event: true, room: roomId, user, msg: "hello" });
        seen = {};
        await setFlag(true);
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        // The provider is still mounted here and watches the flag.
        await act(() => setFlag(false));
    });

    const start = (name = "main"): void => act(() => seen[name]!.startSelection(event, MultiSelectAction.Forward));

    it("provides nothing while the Labs flag is off", async () => {
        await setFlag(false);

        render(provider());

        expect(seen.main).toBeNull();
    });

    it("has no instance until a selection starts", () => {
        render(provider());

        expect(seen.main).not.toBeNull();
        expect(seen.main?.instance).toBeNull();
    });

    it("starts a selection for the given action with the event selected", () => {
        render(provider());

        start();

        expect(seen.main?.instance?.isActive).toBe(true);
        expect(seen.main?.instance?.currentAction).toBe(MultiSelectAction.Forward);
        expect(seen.main?.instance?.isSelected(event.getId()!)).toBe(true);
    });

    it("drops the instance when the selection stops", () => {
        render(provider());
        start();

        act(() => seen.main!.instance!.stop());

        expect(seen.main?.instance).toBeNull();
    });

    it("drops an instance that stopped before the provider could listen to it", () => {
        // Stop the instance as soon as it's created, before the provider's effect subscribes to it.
        const create = MultiSelect.create.bind(MultiSelect);
        vi.spyOn(MultiSelect, "create").mockImplementationOnce(() => {
            const instance = create();
            const startInstance = instance.start.bind(instance);
            vi.spyOn(instance, "start").mockImplementationOnce((options) => {
                startInstance(options);
                instance.stop();
            });
            return instance;
        });
        render(provider());

        start();

        expect(seen.main?.instance).toBeNull();
    });

    it("leaves selection mode when another timeline starts selecting", () => {
        render(
            <>
                {provider({ name: "main" })}
                {provider({ name: "thread", timelineKey: "$thread" })}
            </>,
        );
        start("main");
        const mainInstance = seen.main!.instance!;

        start("thread");

        expect(mainInstance.isActive).toBe(false);
        expect(seen.main?.instance).toBeNull();
        expect(seen.thread?.instance?.isActive).toBe(true);
    });

    it("replaces its own selection when it starts another", () => {
        render(provider());
        start();
        const first = seen.main!.instance!;

        start();

        expect(first.isActive).toBe(false);
        expect(seen.main?.instance).not.toBe(first);
        expect(seen.main?.instance?.isActive).toBe(true);
    });

    it("stops when it starts showing a different timeline", () => {
        const { rerender } = render(provider({ timelineKey: "$thread1" }));
        start();
        const instance = seen.main!.instance!;

        rerender(provider({ timelineKey: "$thread2" }));

        expect(instance.isActive).toBe(false);
        expect(seen.main?.instance).toBeNull();
    });

    it("stops and provides nothing while disabled", () => {
        const { rerender } = render(provider());
        start();
        const instance = seen.main!.instance!;

        rerender(provider({ disabled: true }));

        expect(seen.main).toBeNull();
        expect(instance.isActive).toBe(false);
    });

    it("doesn't start without a timeline set", () => {
        render(provider({ timelineSet: undefined }));

        start();

        expect(seen.main?.instance).toBeNull();
    });

    it("stops the selection when unmounted, as happens on logout", () => {
        const { unmount } = render(provider());
        start();
        const instance = seen.main!.instance!;

        unmount();

        expect(instance.isActive).toBe(false);
    });

    it("ends the selection when the Labs flag is turned off, and can select again when it is turned on", async () => {
        render(provider());
        start();
        const instance = seen.main!.instance!;

        await act(() => setFlag(false));

        expect(seen.main).toBeNull();
        expect(instance.isActive).toBe(false);

        await act(() => setFlag(true));
        start();

        expect(seen.main?.instance).not.toBe(instance);
        expect(seen.main?.instance?.isActive).toBe(true);
    });
});
