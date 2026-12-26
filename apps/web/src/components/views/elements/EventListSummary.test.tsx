/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, afterEach, afterAll, vi, type MockInstance } from "vitest";
import React, { type ComponentProps } from "react";
import { fireEvent, render, type RenderResult } from "test-utils-rtl";
import { type MatrixEvent, RoomMember } from "matrix-js-sdk/src/matrix";
import { KnownMembership, type Membership } from "matrix-js-sdk/src/types";
import {
    getMockClientWithEventEmitter,
    mkEvent,
    mkMembership,
    mockClientMethodsUser,
    unmockClientPeg,
} from "test-utils";

import EventListSummary from "./EventListSummary";
import { Layout } from "../../../settings/enums/Layout";
import SettingsStore from "../../../settings/SettingsStore";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import * as languageSettings from "../../../i18n/settings";
import { ModuleApi } from "../../../modules/Api.ts";
import { CustomComponentsApi } from "../../../modules/customComponentApi.ts";
import { MultiSelectContext } from "../../../contexts/MultiSelectContext";
import { MultiSelect } from "../../../models/MultiSelect";

describe("EventListSummary", function () {
    const spiesToRestore: Array<{ mockRestore: () => void }> = [];
    const trackSpy = <T extends { mockRestore: () => void }>(spy: T): T => {
        spiesToRestore.push(spy);
        return spy;
    };

    const roomId = "!room:server.org";
    // Generate dummy event tiles for use in simulating an expanded MELS
    const generateTiles = (events: MatrixEvent[]) => {
        return events.map((e) => {
            return (
                <div key={e.getId()} className="event_tile">
                    Expanded membership
                </div>
            );
        });
    };

    /**
     * Generates a membership event with the target of the event set as a mocked
     * RoomMember based on `parameters.userId`.
     * @param {string} eventId the ID of the event.
     * @param {object} parameters the parameters to use to create the event.
     * @param {string} parameters.membership the membership to assign to
     * `content.membership`
     * @param {string} parameters.userId the state key and target userId of the event. If
     * `parameters.senderId` is not specified, this is also used as the event sender.
     * @param {string} parameters.prevMembership the membership to assign to
     * `prev_content.membership`.
     * @param {string} parameters.senderId the user ID of the sender of the event.
     * Optional. Defaults to `parameters.userId`.
     * @returns {MatrixEvent} the event created.
     */
    interface MembershipEventParams {
        senderId?: string;
        userId?: string;
        membership: Membership;
        prevMembership?: Membership;
    }
    const generateMembershipEvent = (
        eventId: string,
        { senderId, userId, membership, prevMembership }: MembershipEventParams & { userId: string },
    ): MatrixEvent => {
        const member = new RoomMember(roomId, userId);
        // Use localpart as display name;
        member.name = userId.match(/@([^:]*):/)![1];
        vi.spyOn(member, "getAvatarUrl").mockReturnValue("avatar.jpeg");
        vi.spyOn(member, "getMxcAvatarUrl").mockReturnValue("mxc://avatar.url/image.png");
        const e = mkMembership({
            event: true,
            room: roomId,
            user: senderId || userId,
            skey: userId,
            mship: membership,
            prevMship: prevMembership,
            target: member,
        });
        // Override random event ID to allow for equality tests against tiles from
        // generateTiles
        e.event.event_id = eventId;
        return e;
    };

    // Generate mock MatrixEvents from the array of parameters
    const generateEvents = (parameters: Array<MembershipEventParams & { userId: string }>) => {
        const res: MatrixEvent[] = [];
        for (let i = 0; i < parameters.length; i++) {
            res.push(generateMembershipEvent(`event${i}`, parameters[i]));
        }
        return res;
    };

    // Generate the same sequence of `events` for `n` users, where each user ID
    // is created by replacing the first "$" in userIdTemplate with `i` for
    // `i = 0 .. n`.
    const generateEventsForUsers = (userIdTemplate: string, n: number, events: MembershipEventParams[]) => {
        let eventsForUsers: MatrixEvent[] = [];
        let userId = "";
        for (let i = 0; i < n; i++) {
            userId = userIdTemplate.replace("$", String(i));
            events.forEach((e) => {
                e.userId = userId;
            });
            eventsForUsers = eventsForUsers.concat(
                generateEvents(events as Array<MembershipEventParams & { userId: string }>),
            );
        }
        return eventsForUsers;
    };

    const mockClient = getMockClientWithEventEmitter({
        ...mockClientMethodsUser(),
    });

    const defaultProps: Omit<
        ComponentProps<typeof EventListSummary>,
        "summaryLength" | "threshold" | "avatarsMaxLength"
    > = {
        layout: Layout.Bubble,
        events: [],
        children: [],
    };
    const renderComponent = (props = {}): RenderResult => {
        return render(
            <MatrixClientContext.Provider value={mockClient}>
                <EventListSummary {...defaultProps} {...props} />
            </MatrixClientContext.Provider>,
        );
    };

    beforeEach(function () {
        vi.clearAllMocks();
        vi.spyOn(languageSettings, "getUserLanguage").mockReturnValue("en-GB");
    });

    afterEach(() => {
        for (const spy of spiesToRestore.splice(0)) {
            spy.mockRestore();
        }
    });

    afterAll(() => {
        unmockClientPeg();
    });

    it("renders expanded events if there are less than props.threshold", function () {
        const renderInfoSpy = trackSpy(vi.spyOn(ModuleApi.instance.customComponents, "getMessageRenderInfo"));
        const events = generateEvents([
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props); // matrix cli context wrapper

        const children = container.querySelector(".mx_GenericEventListSummary_unstyledList")!.children;
        expect(children).toHaveLength(1);
        expect(children[0]).toHaveTextContent("Expanded membership");
        expect(children).toMatchSnapshot();
        expect(renderInfoSpy).not.toHaveBeenCalled();
    });

    it("makes its messages options of the timeline while the timeline is selecting", function () {
        const events = generateEvents([
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
        ]);
        const props = { events, children: generateTiles(events), summaryLength: 1, avatarsMaxLength: 5 };
        const renderSummary = (threshold: number, selecting: boolean): RenderResult =>
            render(
                <MatrixClientContext.Provider value={mockClient}>
                    <MultiSelectContext.Provider
                        value={{ instance: selecting ? MultiSelect.create() : null, startSelection: vi.fn() }}
                    >
                        <EventListSummary {...defaultProps} {...props} threshold={threshold} />
                    </MultiSelectContext.Provider>
                </MatrixClientContext.Provider>,
            );

        // Fewer events than the threshold: the summary only lists them.
        let { container, unmount } = renderSummary(3, true);
        expect(container.querySelector(".mx_GenericEventListSummary")).toHaveAttribute("role", "none");
        expect(container.querySelector(".mx_GenericEventListSummary_unstyledList")).toHaveAttribute("role", "none");
        unmount();

        // A summary that the user expanded.
        ({ container, unmount } = renderSummary(2, true));
        fireEvent.click(container.querySelector(".mx_GenericEventListSummary_toggle")!);
        expect(container.querySelector(".mx_GenericEventListSummary")).toHaveAttribute("role", "none");
        expect(container.querySelector(".mx_GenericEventListSummary_unstyledList")).toHaveAttribute("role", "none");
        unmount();

        // Not selecting: the summary is a plain list item with a plain list.
        ({ container } = renderSummary(3, false));
        expect(container.querySelector(".mx_GenericEventListSummary")).not.toHaveAttribute("role");
        expect(container.querySelector(".mx_GenericEventListSummary_unstyledList")).not.toHaveAttribute("role");
    });

    it("includes custom and built-in descriptions in one summary", function () {
        const api = new CustomComponentsApi();
        api.registerMessageRenderer("com.example.notice", () => <span>Notice</span>, {
            renderGroupSummary: { getSummary: (events) => `shared ${events.length} updates` },
        });
        trackSpy(
            vi
                .spyOn(ModuleApi.instance.customComponents, "getMessageRenderInfo")
                .mockImplementation(api.getMessageRenderInfo.bind(api)),
        );
        const joined = generateMembershipEvent("joined", {
            userId: "@user:some.domain",
            prevMembership: KnownMembership.Leave,
            membership: KnownMembership.Join,
        });
        const left = generateMembershipEvent("left", {
            userId: "@user:some.domain",
            prevMembership: KnownMembership.Join,
            membership: KnownMembership.Leave,
        });
        const notices = Array.from({ length: 3 }, () =>
            mkEvent({
                event: true,
                type: "com.example.notice",
                room: roomId,
                user: "@user:some.domain",
                content: {},
            }),
        );
        const { container } = renderComponent({ events: [joined, ...notices, left] });

        const summary = container.querySelector(".mx_GenericEventListSummary_summary")!;
        expect(summary).toHaveTextContent("joined");
        expect(summary).toHaveTextContent("shared 3 updates");
        expect(summary).toHaveTextContent("left");
        expect(summary.textContent!.indexOf("joined")).toBeLessThan(summary.textContent!.indexOf("left"));
        expect(summary.textContent!.indexOf("left")).toBeLessThan(summary.textContent!.indexOf("shared"));
    });

    it("shows an avatar for each sender when they have no uploaded avatar", function () {
        const events = generateEvents([
            { userId: "@user_1:some.domain", membership: KnownMembership.Join },
            { userId: "@user_2:some.domain", membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", membership: KnownMembership.Leave },
        ]);
        for (const event of events) {
            vi.spyOn(event.target!, "getMxcAvatarUrl").mockReturnValue(undefined);
        }

        const { container } = renderComponent({ events });
        expect(container.querySelectorAll(".mx_GenericEventListSummary_avatars .mx_BaseAvatar")).toHaveLength(2);
    });

    it("keeps renderers with matching grouping keys in separate summaries", function () {
        const api = new CustomComponentsApi();
        for (const kind of ["first", "second", "explicit-empty"]) {
            api.registerMessageRenderer(`com.example.${kind}`, () => <span>Notice</span>, {
                renderGroupSummary: {
                    getKey: kind === "explicit-empty" ? () => "" : undefined,
                    getSummary: (events) => `${kind}: ${events.length} events`,
                },
            });
        }
        trackSpy(
            vi
                .spyOn(ModuleApi.instance.customComponents, "getMessageRenderInfo")
                .mockImplementation(api.getMessageRenderInfo.bind(api)),
        );
        const events = ["first", "second", "explicit-empty", "first", "second", "explicit-empty"].map((kind) =>
            mkEvent({
                event: true,
                type: `com.example.${kind}`,
                room: roomId,
                user: "@user:some.domain",
                content: {},
            }),
        );

        const { container } = renderComponent({ events });
        const summary = container.querySelector(".mx_GenericEventListSummary_summary")!;
        expect(summary).toHaveTextContent("first: 2 events");
        expect(summary).toHaveTextContent("second: 2 events");
        expect(summary).toHaveTextContent("explicit-empty: 2 events");
    });

    it("looks up custom summaries only while collapsed", function () {
        const events = generateEvents([
            { userId: "@user:some.domain", membership: KnownMembership.Join },
            { userId: "@user:some.domain", membership: KnownMembership.Leave },
            { userId: "@user:some.domain", membership: KnownMembership.Join },
        ]);
        const renderInfoSpy = trackSpy(vi.spyOn(ModuleApi.instance.customComponents, "getMessageRenderInfo"));
        const { getByRole } = renderComponent({ events, startExpanded: true });
        expect(renderInfoSpy).not.toHaveBeenCalled();

        fireEvent.click(getByRole("button", { name: /collapse/i }));
        expect(renderInfoSpy).toHaveBeenCalledTimes(events.length);
    });

    it("renders expanded events if there are less than props.threshold for join and leave", function () {
        const events = generateEvents([
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props); // matrix cli context wrapper

        const children = container.querySelector(".mx_GenericEventListSummary_unstyledList")!.children;
        expect(children).toHaveLength(2);
        expect(children[0]).toHaveTextContent("Expanded membership");
        expect(children[1]).toHaveTextContent("Expanded membership");
        expect(children).toMatchSnapshot();
    });

    it("renders collapsed events if events.length = props.threshold", function () {
        const events = generateEvents([
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent("user_1 joined and left and joined");
        expect(summary).toMatchSnapshot();
    });

    it("truncates long join,leave repetitions", function () {
        const events = generateEvents([
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent("user_1 joined and left 7 times");
        expect(summary).toMatchSnapshot();
    });

    it("truncates long join,leave repetitions between other events", function () {
        const events = generateEvents([
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Ban,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Leave,
                membership: KnownMembership.Invite,
                senderId: "@some_other_user:some.domain",
            },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");

        // The sequence was summarised correctly
        expect(summary).toHaveTextContent("user_1 was unbanned, joined and left 7 times and was invited");

        // And there is no spoiler on the user's name since they were not banned
        expect(summary).not.toContainHTML("mx_EventTile_spoiler_content");
        expect(summary).toMatchSnapshot();
    });

    it("truncates multiple sequences of repetitions with other events between", function () {
        const events = generateEvents([
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Ban,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Leave,
                membership: KnownMembership.Ban,
                senderId: "@some_other_user:some.domain",
            },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Ban, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Leave,
                membership: KnownMembership.Invite,
                senderId: "@some_other_user:some.domain",
            },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");

        // The sequence was summarised correctly
        expect(summary).toHaveTextContent(
            "user_1 was unbanned, joined and left 2 times, was banned, joined and left 3 times and was invited",
        );

        // And the banned user's name is hidden within a spoiler
        expect(summary).toContainHTML('<span class="mx_EventTile_spoiler_content">user_1</span>');
        expect(summary).toMatchSnapshot();
    });

    it("handles multiple users following the same sequence of memberships", function () {
        const events = generateEvents([
            // user_1
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Ban,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Leave,
                membership: KnownMembership.Ban,
                senderId: "@some_other_user:some.domain",
            },
            // user_2
            {
                userId: "@user_2:some.domain",
                prevMembership: KnownMembership.Ban,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            { userId: "@user_2:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_2:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_2:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_2:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            {
                userId: "@user_2:some.domain",
                prevMembership: KnownMembership.Leave,
                membership: KnownMembership.Ban,
                senderId: "@some_other_user:some.domain",
            },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");

        // The sequence was summarised correctly
        expect(summary).toHaveTextContent(
            "user_1 and one other were unbanned, joined and left 2 times and were banned",
        );

        // And the banned user's name is hidden within a spoiler
        expect(summary).toContainHTML('<span class="mx_EventTile_spoiler_content">user_1</span>');
        expect(summary).toMatchSnapshot();
    });

    it("handles many users following the same sequence of memberships", function () {
        const events = generateEventsForUsers("@user_$:some.domain", 20, [
            {
                prevMembership: KnownMembership.Ban,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            { prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            {
                prevMembership: KnownMembership.Leave,
                membership: KnownMembership.Ban,
                senderId: "@some_other_user:some.domain",
            },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");

        // The sequence was summarised correctly
        expect(summary).toHaveTextContent(
            "user_0 and 19 others were unbanned, joined and left 2 times and were banned",
        );

        // And the banned user's name is hidden within a spoiler
        expect(summary).toContainHTML('<span class="mx_EventTile_spoiler_content">user_0</span>');
        expect(summary).toMatchSnapshot();
    });

    it("correctly orders sequences of transitions by the order of their first event", function () {
        const events = generateEvents([
            {
                userId: "@user_2:some.domain",
                prevMembership: KnownMembership.Ban,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Ban,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Leave,
                membership: KnownMembership.Ban,
                senderId: "@some_other_user:some.domain",
            },
            { userId: "@user_2:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_2:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            { userId: "@user_2:some.domain", prevMembership: KnownMembership.Leave, membership: KnownMembership.Join },
            { userId: "@user_2:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent(
            "user_2 was unbanned and joined and left 2 times, user_1 was unbanned, " +
                "joined and left 2 times and was banned",
        );
        expect(summary).toMatchSnapshot();
    });

    it("correctly identifies transitions", function () {
        const events = generateEvents([
            // invited
            { userId: "@user_1:some.domain", membership: KnownMembership.Invite },
            // knocked
            { userId: "@user_1:some.domain", membership: KnownMembership.Knock },
            // banned
            { userId: "@user_1:some.domain", membership: KnownMembership.Ban },
            // joined
            { userId: "@user_1:some.domain", membership: KnownMembership.Join },
            // invite_reject
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Invite,
                membership: KnownMembership.Leave,
            },
            // left
            { userId: "@user_1:some.domain", prevMembership: KnownMembership.Join, membership: KnownMembership.Leave },
            // invite_withdrawal
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Invite,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            // unbanned
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Ban,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            // kicked
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Join,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            // default for sender=target (leave)
            {
                userId: "@user_1:some.domain",
                prevMembership: "????" as Membership,
                membership: KnownMembership.Leave,
                senderId: "@user_1:some.domain",
            },
            // default for sender<>target (kicked)
            {
                userId: "@user_1:some.domain",
                prevMembership: "????" as Membership,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent(
            "user_1 was invited, requested to join, was banned, joined, rejected their invitation, left, " +
                "had their invitation withdrawn, was unbanned, was removed, left and was removed",
        );
        expect(summary).toMatchSnapshot();
    });

    describe("knocks (ask to join enabled)", () => {
        let getValueSpy: MockInstance;

        beforeEach(() => {
            getValueSpy = vi
                .spyOn(SettingsStore, "getValue")
                .mockImplementation((name): any => name === "feature_ask_to_join");
        });

        afterEach(() => {
            getValueSpy.mockRestore();
        });

        it("summarises a knock that is accepted and joined", function () {
            const events = generateEvents([
                { userId: "@user_1:some.domain", membership: KnownMembership.Knock },
                {
                    userId: "@user_1:some.domain",
                    prevMembership: KnownMembership.Knock,
                    membership: KnownMembership.Invite,
                    senderId: "@some_other_user:some.domain",
                },
                {
                    userId: "@user_1:some.domain",
                    prevMembership: KnownMembership.Invite,
                    membership: KnownMembership.Join,
                },
            ]);
            const props = {
                events: events,
                children: generateTiles(events),
                summaryLength: 1,
                avatarsMaxLength: 5,
                threshold: 3,
            };

            const { container } = renderComponent(props);
            const summary = container.querySelector(".mx_GenericEventListSummary_summary");
            expect(summary).toHaveTextContent("user_1 requested to join, was granted access and joined");
            expect(summary).toMatchSnapshot();
        });

        it("summarises a knock that is retracted and one that is denied", function () {
            const events = generateEvents([
                { userId: "@user_1:some.domain", membership: KnownMembership.Knock },
                {
                    userId: "@user_1:some.domain",
                    prevMembership: KnownMembership.Knock,
                    membership: KnownMembership.Leave,
                    senderId: "@user_1:some.domain",
                },
                { userId: "@user_1:some.domain", membership: KnownMembership.Knock },
                {
                    userId: "@user_1:some.domain",
                    prevMembership: KnownMembership.Knock,
                    membership: KnownMembership.Leave,
                    senderId: "@some_other_user:some.domain",
                },
            ]);
            const props = {
                events: events,
                children: generateTiles(events),
                summaryLength: 1,
                avatarsMaxLength: 5,
                threshold: 3,
            };

            const { container } = renderComponent(props);
            const summary = container.querySelector(".mx_GenericEventListSummary_summary");
            expect(summary).toHaveTextContent(
                "user_1 requested to join, cancelled their request to join, requested to join and had their request to join rejected",
            );
            expect(summary).toMatchSnapshot();
        });

        it("falls back to invited when the ask to join labs flag is disabled", function () {
            getValueSpy.mockReturnValue(false);
            const events = generateEvents([
                {
                    userId: "@user_1:some.domain",
                    prevMembership: KnownMembership.Knock,
                    membership: KnownMembership.Invite,
                    senderId: "@some_other_user:some.domain",
                },
                {
                    userId: "@user_1:some.domain",
                    prevMembership: KnownMembership.Invite,
                    membership: KnownMembership.Join,
                },
            ]);
            const props = {
                events: events,
                children: generateTiles(events),
                summaryLength: 1,
                avatarsMaxLength: 5,
                threshold: 2,
            };

            const { container } = renderComponent(props);
            const summary = container.querySelector(".mx_GenericEventListSummary_summary");
            expect(summary).toHaveTextContent("user_1 was invited and joined");
        });
    });

    it("handles invitation plurals correctly when there are multiple users", function () {
        const events = generateEvents([
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Invite,
                membership: KnownMembership.Leave,
            },
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Invite,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
            {
                userId: "@user_2:some.domain",
                prevMembership: KnownMembership.Invite,
                membership: KnownMembership.Leave,
            },
            {
                userId: "@user_2:some.domain",
                prevMembership: KnownMembership.Invite,
                membership: KnownMembership.Leave,
                senderId: "@some_other_user:some.domain",
            },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent(
            "user_1 and one other rejected their invitations and had their invitations withdrawn",
        );
        expect(summary).toMatchSnapshot();
    });

    it("handles invitation plurals correctly when there are multiple invites", function () {
        const events = generateEvents([
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Invite,
                membership: KnownMembership.Leave,
            },
            {
                userId: "@user_1:some.domain",
                prevMembership: KnownMembership.Invite,
                membership: KnownMembership.Leave,
            },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 1,
            avatarsMaxLength: 5,
            threshold: 1, // threshold = 1 to force collapse
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent("user_1 rejected their invitation 2 times");
        expect(summary).toMatchSnapshot();
    });

    it('handles a summary length = 2, with no "others"', function () {
        const events = generateEvents([
            { userId: "@user_1:some.domain", membership: KnownMembership.Join },
            { userId: "@user_1:some.domain", membership: KnownMembership.Join },
            { userId: "@user_2:some.domain", membership: KnownMembership.Join },
            { userId: "@user_2:some.domain", membership: KnownMembership.Join },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 2,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent("user_1 and user_2 joined 2 times");
        expect(summary).toMatchSnapshot();
    });

    it('handles a summary length = 2, with 1 "other"', function () {
        const events = generateEvents([
            { userId: "@user_1:some.domain", membership: KnownMembership.Join },
            { userId: "@user_2:some.domain", membership: KnownMembership.Join },
            { userId: "@user_3:some.domain", membership: KnownMembership.Join },
        ]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 2,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent("user_1, user_2 and one other joined");
        expect(summary).toMatchSnapshot();
    });

    it('handles a summary length = 2, with many "others"', function () {
        const events = generateEventsForUsers("@user_$:some.domain", 20, [{ membership: KnownMembership.Join }]);
        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 2,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent("user_0, user_1 and 18 others joined");
        expect(summary).toMatchSnapshot();
    });

    it("should not blindly group 3pid invites and treat them as distinct users instead", () => {
        const events = [
            mkEvent({
                event: true,
                skey: "randomstring1",
                user: "@user1:server",
                type: "m.room.third_party_invite",
                content: {
                    display_name: "n...@d...",
                    key_validity_url: "https://blah",
                    public_key: "public_key",
                },
            }),
            mkEvent({
                event: true,
                skey: "randomstring2",
                user: "@user1:server",
                type: "m.room.third_party_invite",
                content: {
                    display_name: "n...@d...",
                    key_validity_url: "https://blah",
                    public_key: "public_key",
                },
            }),
            mkEvent({
                event: true,
                skey: "randomstring3",
                user: "@user1:server",
                type: "m.room.third_party_invite",
                content: {
                    display_name: "d...@w...",
                    key_validity_url: "https://blah",
                    public_key: "public_key",
                },
            }),
        ];

        const props = {
            events: events,
            children: generateTiles(events),
            summaryLength: 2,
            avatarsMaxLength: 5,
            threshold: 3,
        };

        const { container } = renderComponent(props);
        const summary = container.querySelector(".mx_GenericEventListSummary_summary");
        expect(summary).toHaveTextContent("n...@d... was invited 2 times, d...@w... was invited");
        expect(summary).toMatchSnapshot();
    });

    describe("profile changes", () => {
        /**
         * Generates a join -> join membership event with the given profile fields spliced into
         * `content` and `prev_content`, so that the null-versus-absent cases can be exercised.
         */
        const generateProfileEvent = (
            userId: string,
            prevProfile: Record<string, string | null>,
            profile: Record<string, string | null>,
        ): MatrixEvent => {
            const member = new RoomMember(roomId, userId);
            member.name = userId.match(/@([^:]*):/)![1];
            const e = mkEvent({
                event: true,
                type: "m.room.member",
                room: roomId,
                user: userId,
                skey: userId,
                content: { membership: KnownMembership.Join, ...profile },
                prev_content: { membership: KnownMembership.Join, ...prevProfile },
            });
            e.event.event_id = "event0";
            e.target = member;
            return e;
        };

        const summaryFor = (event: MatrixEvent): string => {
            const { container } = renderComponent({
                events: [event],
                children: generateTiles([event]),
                summaryLength: 1,
                avatarsMaxLength: 5,
                threshold: 1,
            });
            return container.querySelector(".mx_GenericEventListSummary_summary")!.textContent!;
        };

        it("treats an explicit null avatar_url the same as an absent one", () => {
            const event = generateProfileEvent("@user_1:some.domain", {}, { avatar_url: null });
            expect(summaryFor(event)).toBe("user_1 made no changes");
        });

        it("treats an explicit null displayname the same as an absent one", () => {
            const event = generateProfileEvent("@user_1:some.domain", {}, { displayname: null });
            expect(summaryFor(event)).toBe("user_1 made no changes");
        });

        it("still reports a real avatar change", () => {
            const event = generateProfileEvent(
                "@user_1:some.domain",
                { avatar_url: "mxc://server/old" },
                { avatar_url: "mxc://server/new" },
            );
            expect(summaryFor(event)).toBe("user_1 changed their profile picture");
        });

        it("still reports a real name change", () => {
            const event = generateProfileEvent("@user_1:some.domain", { displayname: "Old" }, { displayname: "New" });
            expect(summaryFor(event)).toBe("user_1 changed their name");
        });

        it("still reports an avatar being removed", () => {
            const event = generateProfileEvent(
                "@user_1:some.domain",
                { avatar_url: "mxc://server/old" },
                { avatar_url: null },
            );
            expect(summaryFor(event)).toBe("user_1 changed their profile picture");
        });
    });
});
