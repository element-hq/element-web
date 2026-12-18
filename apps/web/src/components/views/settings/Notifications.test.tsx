/*
Copyright 2024 New Vector Ltd.
Copyright 2022, 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
    type IPushRule,
    type IPushRules,
    RuleId,
    type IPusher,
    LOCAL_NOTIFICATION_SETTINGS_PREFIX,
    MatrixEvent,
    Room,
    PushRuleActionName,
    TweakName,
    ConditionKind,
    type IPushRuleCondition,
    PushRuleKind,
    type IThreepid,
    ThreepidMedium,
    MatrixError,
} from "matrix-js-sdk/src/matrix";
import { secureRandomString } from "matrix-js-sdk/src/randomstring";
import {
    act,
    fireEvent,
    getByTestId,
    render,
    screen,
    waitFor,
    waitForElementToBeRemoved,
    within,
} from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { PushProcessor } from "matrix-js-sdk/src/pushprocessor";
import { clearAllModals, getMockClientWithEventEmitter, mkMessage, mockClientMethodsUser } from "test-utils";

import Notifications from "./Notifications";
import SettingsStore from "../../../settings/SettingsStore";
import { StandardActions } from "../../../notifications/StandardActions";

// don't pollute test output with error logs from mock rejections
vi.mock("matrix-js-sdk/src/logger");

// Avoid indirectly importing any eagerly created stores that would require extra setup
vi.mock("../../../Notifier");

const masterRule: IPushRule = {
    actions: [PushRuleActionName.DontNotify],
    conditions: [],
    default: true,
    enabled: false,
    rule_id: RuleId.Master,
};
const oneToOneRule: IPushRule = {
    conditions: [
        { kind: ConditionKind.RoomMemberCount, is: "2" },
        { kind: ConditionKind.EventMatch, key: "type", pattern: "m.room.message" },
    ],
    actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight, value: false }],
    rule_id: ".m.rule.room_one_to_one",
    default: true,
    enabled: true,
} as IPushRule;
const encryptedOneToOneRule: IPushRule = {
    conditions: [
        { kind: ConditionKind.RoomMemberCount, is: "2" },
        { kind: ConditionKind.EventMatch, key: "type", pattern: "m.room.encrypted" },
    ],
    actions: [
        PushRuleActionName.Notify,
        { set_tweak: TweakName.Sound, value: "default" },
        { set_tweak: TweakName.Highlight, value: false },
    ],
    rule_id: ".m.rule.encrypted_room_one_to_one",
    default: true,
    enabled: true,
} as IPushRule;
const groupRule = {
    conditions: [{ kind: ConditionKind.EventMatch, key: "type", pattern: "m.room.message" }],
    actions: [
        PushRuleActionName.Notify,
        { set_tweak: TweakName.Sound, value: "default" },
        { set_tweak: TweakName.Highlight, value: false },
    ],
    rule_id: ".m.rule.message",
    default: true,
    enabled: true,
};
const encryptedGroupRule: IPushRule = {
    conditions: [{ kind: ConditionKind.EventMatch, key: "type", pattern: "m.room.encrypted" }],
    actions: [PushRuleActionName.DontNotify],
    rule_id: ".m.rule.encrypted",
    default: true,
    enabled: true,
} as IPushRule;

const bananaRule = {
    actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight, value: false }],
    pattern: "banana",
    rule_id: "banana",
    default: false,
    enabled: true,
} as IPushRule;

// Legacy text-matching mention rules, removed from the spec in Matrix v1.17 (MSC4210).
// Servers may or may not still serve them.
const containsUserNameRule = {
    actions: [
        PushRuleActionName.Notify,
        { set_tweak: TweakName.Sound, value: "default" },
        { set_tweak: TweakName.Highlight },
    ],
    pattern: "kadev1",
    rule_id: ".m.rule.contains_user_name",
    default: true,
    enabled: true,
} as IPushRule;
const containsDisplayNameRule = {
    conditions: [{ kind: "contains_display_name" }],
    actions: [
        PushRuleActionName.Notify,
        { set_tweak: TweakName.Sound, value: "default" },
        { set_tweak: TweakName.Highlight },
    ],
    rule_id: ".m.rule.contains_display_name",
    default: true,
    enabled: true,
} as IPushRule;
const roomNotifRule = {
    conditions: [
        { kind: ConditionKind.EventMatch, key: "content.body", pattern: "@room" },
        { kind: "sender_notification_permission", key: "room" },
    ],
    actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight, value: true }],
    rule_id: ".m.rule.roomnotif",
    default: true,
    enabled: true,
} as IPushRule;
const legacyMentionRuleIds: string[] = [
    containsUserNameRule.rule_id,
    containsDisplayNameRule.rule_id,
    roomNotifRule.rule_id,
];

// Intentional mention rules (Matrix v1.7). While the server serves the legacy rules these are
// their synced rules; once it does not, they take the legacy rules' place in the settings.
const isUserMentionRule = {
    conditions: [
        {
            kind: ConditionKind.EventPropertyContains,
            key: "content.m\\.mentions.user_ids",
            value: "@kadev1:matrix.org",
        },
    ],
    actions: [
        PushRuleActionName.Notify,
        { set_tweak: TweakName.Sound, value: "default" },
        { set_tweak: TweakName.Highlight },
    ],
    rule_id: ".m.rule.is_user_mention",
    default: true,
    enabled: true,
} as IPushRule;
const isRoomMentionRule = {
    conditions: [
        { kind: ConditionKind.EventPropertyIs, key: "content.m\\.mentions.room", value: true },
        { kind: ConditionKind.SenderNotificationPermission, key: "room" },
    ],
    actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight }],
    rule_id: ".m.rule.is_room_mention",
    default: true,
    enabled: true,
} as IPushRule;

const pushRules: IPushRules = {
    global: {
        underride: [
            {
                conditions: [{ kind: ConditionKind.EventMatch, key: "type", pattern: "m.call.invite" }],
                actions: [
                    PushRuleActionName.Notify,
                    { set_tweak: TweakName.Sound, value: "ring" },
                    { set_tweak: TweakName.Highlight, value: false },
                ],
                rule_id: ".m.rule.call",
                default: true,
                enabled: true,
            },
            oneToOneRule,
            encryptedOneToOneRule,
            groupRule,
            encryptedGroupRule,
            {
                conditions: [
                    { kind: ConditionKind.EventMatch, key: "type", pattern: "im.vector.modular.widgets" },
                    { kind: ConditionKind.EventMatch, key: "content.type", pattern: "jitsi" },
                    { kind: ConditionKind.EventMatch, key: "state_key", pattern: "*" },
                ],
                actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight, value: false }],
                rule_id: ".im.vector.jitsi",
                default: true,
                enabled: true,
            },
        ],
        sender: [],
        room: [
            {
                actions: [PushRuleActionName.DontNotify],
                rule_id: "!zJPyWqpMorfCcWObge:matrix.org",
                default: false,
                enabled: true,
            },
        ],
        content: [bananaRule, containsUserNameRule],
        override: [
            {
                conditions: [],
                actions: [PushRuleActionName.DontNotify],
                rule_id: ".m.rule.master",
                default: true,
                enabled: false,
            },
            {
                conditions: [{ kind: ConditionKind.EventMatch, key: "content.msgtype", pattern: "m.notice" }],
                actions: [PushRuleActionName.DontNotify],
                rule_id: ".m.rule.suppress_notices",
                default: true,
                enabled: true,
            },
            {
                conditions: [
                    { kind: ConditionKind.EventMatch, key: "type", pattern: "m.room.member" },
                    { kind: ConditionKind.EventMatch, key: "content.membership", pattern: "invite" },
                    { kind: ConditionKind.EventMatch, key: "state_key", pattern: "@kadev1:matrix.org" },
                ],
                actions: [
                    PushRuleActionName.Notify,
                    { set_tweak: TweakName.Sound, value: "default" },
                    { set_tweak: TweakName.Highlight, value: false },
                ],
                rule_id: ".m.rule.invite_for_me",
                default: true,
                enabled: true,
            },
            {
                conditions: [{ kind: ConditionKind.EventMatch, key: "type", pattern: "m.room.member" }],
                actions: [PushRuleActionName.DontNotify],
                rule_id: ".m.rule.member_event",
                default: true,
                enabled: true,
            },
            isUserMentionRule,
            containsDisplayNameRule,
            isRoomMentionRule,
            roomNotifRule,
            {
                conditions: [
                    { kind: ConditionKind.EventMatch, key: "type", pattern: "m.room.tombstone" },
                    { kind: ConditionKind.EventMatch, key: "state_key", pattern: "" },
                ],
                actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight, value: true }],
                rule_id: ".m.rule.tombstone",
                default: true,
                enabled: true,
            },
            {
                conditions: [{ kind: ConditionKind.EventMatch, key: "type", pattern: "m.reaction" }],
                actions: [PushRuleActionName.DontNotify],
                rule_id: ".m.rule.reaction",
                default: true,
                enabled: true,
            },
        ],
    },
    device: {},
} as IPushRules;

const flushPromises = async () => await new Promise((resolve) => window.setTimeout(resolve));

describe("<Notifications />", () => {
    const getComponent = () => render(<Notifications />);

    // get component, wait for async data and force a render
    const getComponentAndWait = async () => {
        const component = getComponent();
        await waitForElementToBeRemoved(() => component.queryAllByRole("progressbar"));
        return component;
    };

    const mockClient = getMockClientWithEventEmitter({
        ...mockClientMethodsUser(),
        getPushRules: vi.fn(),
        getPushers: vi.fn(),
        getThreePids: vi.fn(),
        setPusher: vi.fn(),
        removePusher: vi.fn(),
        setPushRuleEnabled: vi.fn(),
        setPushRuleActions: vi.fn(),
        getRooms: vi.fn().mockReturnValue([]),
        getAccountData: vi.fn().mockImplementation((eventType) => {
            if (eventType.startsWith(LOCAL_NOTIFICATION_SETTINGS_PREFIX.name)) {
                return new MatrixEvent({
                    type: eventType,
                    content: {
                        is_silenced: false,
                    },
                });
            }
        }),
        setAccountData: vi.fn(),
        sendReadReceipt: vi.fn(),
        setRoomReadMarkers: vi.fn(),
        supportsThreads: vi.fn().mockReturnValue(true),
        isInitialSyncComplete: vi.fn().mockReturnValue(false),
        addPushRule: vi.fn().mockResolvedValue({}),
        deletePushRule: vi.fn().mockResolvedValue({}),
    });
    mockClient.getPushRules.mockResolvedValue(pushRules);

    beforeEach(async () => {
        let i = 0;
        vi.mocked(secureRandomString).mockImplementation(() => {
            return "testid_" + i++;
        });

        mockClient.getPushRules.mockClear().mockResolvedValue(pushRules);
        mockClient.getPushers.mockClear().mockResolvedValue({ pushers: [] });
        mockClient.getThreePids.mockClear().mockResolvedValue({ threepids: [] });
        mockClient.setPusher.mockReset().mockResolvedValue({});
        mockClient.removePusher.mockClear().mockResolvedValue({});
        mockClient.setPushRuleActions.mockReset().mockResolvedValue({});
        mockClient.pushRules = pushRules;
        mockClient.getPushRules.mockClear().mockResolvedValue(pushRules);
        mockClient.addPushRule.mockClear();
        mockClient.deletePushRule.mockClear();
        // @ts-expect-error
        mockClient.pushProcessor = new PushProcessor(mockClient);

        userEvent.setup();

        await clearAllModals();
    });

    it("renders spinner while loading", async () => {
        getComponent();
        expect(screen.getByTestId("spinner")).toBeInTheDocument();
    });

    it("renders error message when fetching push rules fails", async () => {
        mockClient.getPushRules.mockRejectedValue({});
        await getComponentAndWait();
        expect(screen.getByTestId("error-message")).toBeInTheDocument();
    });
    it("renders error message when fetching pushers fails", async () => {
        mockClient.getPushers.mockRejectedValue({});
        await getComponentAndWait();
        expect(screen.getByTestId("error-message")).toBeInTheDocument();
    });
    it("renders error message when fetching threepids fails", async () => {
        mockClient.getThreePids.mockRejectedValue({});
        await getComponentAndWait();
        expect(screen.getByTestId("error-message")).toBeInTheDocument();
    });

    describe("main notification switches", () => {
        it("renders only enable notifications switch when notifications are disabled", async () => {
            const disableNotificationsPushRules = {
                global: {
                    ...pushRules.global,
                    override: [{ ...masterRule, enabled: true }],
                },
            } as unknown as IPushRules;
            mockClient.getPushRules.mockClear().mockResolvedValue(disableNotificationsPushRules);
            const { container } = await getComponentAndWait();

            expect(container).toMatchSnapshot();
        });
        it("renders switches correctly", async () => {
            await getComponentAndWait();

            expect(screen.getByLabelText("Enable notifications for this account")).toBeInTheDocument();
            expect(screen.getByLabelText("Enable notifications for this device")).toBeInTheDocument();
            expect(screen.getByLabelText("Enable desktop notifications for this device")).toBeInTheDocument();
            expect(screen.getByLabelText("Show message in desktop notification")).toBeInTheDocument();
            expect(screen.getByLabelText("Enable audible notifications for this device")).toBeInTheDocument();
        });

        describe("email switches", () => {
            const testEmail = "tester@test.com";
            beforeEach(() => {
                mockClient.getThreePids.mockResolvedValue({
                    threepids: [
                        // should render switch bc pushKey and address match
                        {
                            medium: ThreepidMedium.Email,
                            address: testEmail,
                        } as unknown as IThreepid,
                    ],
                });
            });

            it("renders email switches correctly when email 3pids exist", async () => {
                await getComponentAndWait();
                expect(screen.getByLabelText(`Enable email notifications for ${testEmail}`)).toBeInTheDocument();
            });

            it("renders email switches correctly when notifications are on for email", async () => {
                mockClient.getPushers.mockResolvedValue({
                    pushers: [{ kind: "email", pushkey: testEmail } as unknown as IPusher],
                });
                await getComponentAndWait();

                const emailSwitch = screen.getByLabelText(`Enable email notifications for ${testEmail}`);
                expect(emailSwitch).toBeChecked();
            });

            it("enables email notification when toggling on", async () => {
                await getComponentAndWait();

                const emailToggle = screen.getByLabelText(`Enable email notifications for ${testEmail}`);
                fireEvent.click(emailToggle);

                expect(mockClient.setPusher).toHaveBeenCalledWith(
                    expect.objectContaining({
                        kind: "email",
                        app_id: "m.email",
                        pushkey: testEmail,
                        app_display_name: "Email Notifications",
                        device_display_name: testEmail,
                        append: true,
                    }),
                );
            });

            it("displays error when pusher update fails", async () => {
                mockClient.setPusher.mockRejectedValue({});
                await getComponentAndWait();

                const emailToggle = screen.getByLabelText(`Enable email notifications for ${testEmail}`);
                fireEvent.click(emailToggle);

                // force render
                await flushPromises();

                const dialog = await screen.findByRole("dialog");

                expect(
                    within(dialog).getByText("An error occurred whilst saving your notification preferences."),
                ).toBeInTheDocument();

                // dismiss the dialog
                fireEvent.click(within(dialog).getByText("OK"));
                expect(screen.getByTestId("error-message")).toBeInTheDocument();
            });

            it("enables email notification when toggling off", async () => {
                const testPusher = {
                    kind: "email",
                    pushkey: "tester@test.com",
                    app_id: "testtest",
                } as unknown as IPusher;
                mockClient.getPushers.mockResolvedValue({ pushers: [testPusher] });
                await getComponentAndWait();

                const emailToggle = screen.getByLabelText(`Enable email notifications for ${testEmail}`);
                fireEvent.click(emailToggle);

                expect(mockClient.removePusher).toHaveBeenCalledWith(testPusher.pushkey, testPusher.app_id);
            });
        });

        it("toggles master switch correctly", async () => {
            await getComponentAndWait();

            // master switch is on
            expect(screen.getByLabelText("Enable notifications for this account")).toBeChecked();
            fireEvent.click(screen.getByLabelText("Enable notifications for this account"));

            await flushPromises();

            expect(mockClient.setPushRuleEnabled).toHaveBeenCalledWith("global", "override", ".m.rule.master", true);
        });

        it("toggles and sets settings correctly", async () => {
            await getComponentAndWait();
            let audioNotifsToggle!: HTMLInputElement;

            const update = () => {
                audioNotifsToggle = screen.getByLabelText("Enable audible notifications for this device");
            };
            update();

            expect(audioNotifsToggle).toBeChecked();
            expect(SettingsStore.getValue("audioNotificationsEnabled")).toEqual(true);

            fireEvent.click(audioNotifsToggle);
            update();

            expect(audioNotifsToggle).not.toBeChecked();
            expect(SettingsStore.getValue("audioNotificationsEnabled")).toEqual(false);
        });
    });

    describe("individual notification level settings", () => {
        it("renders categories correctly", async () => {
            await getComponentAndWait();

            expect(screen.getByTestId("notif-section-vector_global")).toBeInTheDocument();
            expect(screen.getByTestId("notif-section-vector_mentions")).toBeInTheDocument();
            expect(screen.getByTestId("notif-section-vector_other")).toBeInTheDocument();
        });

        it("renders radios correctly", async () => {
            await getComponentAndWait();
            const section = "vector_global";

            const globalSection = screen.getByTestId(`notif-section-${section}`);
            // 4 notification rules with class 'global'
            expect(globalSection.querySelectorAll("fieldset").length).toEqual(4);
            // oneToOneRule is set to 'on'
            const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);
            expect(oneToOneRuleElement.querySelector("[aria-label='On']")).toBeInTheDocument();
            // encryptedOneToOneRule is set to 'loud'
            const encryptedOneToOneElement = screen.getByTestId(section + encryptedOneToOneRule.rule_id);
            expect(encryptedOneToOneElement.querySelector("[aria-label='Noisy']")).toBeInTheDocument();
            // encryptedGroupRule is set to 'off'
            const encryptedGroupElement = screen.getByTestId(section + encryptedGroupRule.rule_id);
            expect(encryptedGroupElement.querySelector("[aria-label='Off']")).toBeInTheDocument();
        });

        it("updates notification level when changed", async () => {
            await getComponentAndWait();
            const section = "vector_global";

            // oneToOneRule is set to 'on'
            // and is kind: 'underride'
            const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);

            await act(async () => {
                const offToggle = oneToOneRuleElement.querySelector('input[type="radio"]')!;
                fireEvent.click(offToggle);
            });

            expect(mockClient.setPushRuleEnabled).toHaveBeenCalledWith(
                "global",
                "underride",
                oneToOneRule.rule_id,
                true,
            );

            // actions for '.m.rule.room_one_to_one' state is ACTION_DONT_NOTIFY
            expect(mockClient.setPushRuleActions).toHaveBeenCalledWith(
                "global",
                "underride",
                oneToOneRule.rule_id,
                StandardActions.ACTION_DONT_NOTIFY,
            );
        });

        it("adds an error message when updating notification level fails", async () => {
            await getComponentAndWait();
            const section = "vector_global";

            const error = new Error("oups");
            mockClient.setPushRuleEnabled.mockRejectedValue(error);

            // oneToOneRule is set to 'on'
            // and is kind: 'underride'
            const offToggle = screen.getByTestId(section + oneToOneRule.rule_id).querySelector('input[type="radio"]')!;
            await act(() => {
                fireEvent.click(offToggle);
            });

            await flushPromises();

            // error message attached to oneToOne rule
            const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);
            // old value still shown as selected
            expect(within(oneToOneRuleElement).getByLabelText("On")).toBeChecked();
            expect(
                within(oneToOneRuleElement).getByText(
                    "An error occurred when updating your notification preferences. Please try to toggle your option again.",
                ),
            ).toBeInTheDocument();
        });

        it("clears error message for notification rule on retry", async () => {
            await getComponentAndWait();
            const section = "vector_global";

            const error = new Error("oups");
            mockClient.setPushRuleEnabled.mockRejectedValueOnce(error).mockResolvedValue({});

            // oneToOneRule is set to 'on'
            // and is kind: 'underride'
            const offToggle = screen.getByTestId(section + oneToOneRule.rule_id).querySelector('input[type="radio"]')!;
            await act(() => {
                fireEvent.click(offToggle);
            });

            await flushPromises();

            // error message attached to oneToOne rule
            const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);
            expect(
                within(oneToOneRuleElement).getByText(
                    "An error occurred when updating your notification preferences. Please try to toggle your option again.",
                ),
            ).toBeInTheDocument();

            // retry
            fireEvent.click(offToggle);

            // error removed as soon as we start request
            expect(
                within(oneToOneRuleElement).queryByText(
                    "An error occurred when updating your notification preferences. Please try to toggle your option again.",
                ),
            ).not.toBeInTheDocument();

            await flushPromises();

            // no error after successful change
            expect(
                within(oneToOneRuleElement).queryByText(
                    "An error occurred when updating your notification preferences. Please try to toggle your option again.",
                ),
            ).not.toBeInTheDocument();
        });

        describe("synced rules", () => {
            const pollStartOneToOne = {
                conditions: [
                    {
                        kind: ConditionKind.RoomMemberCount,
                        is: "2",
                    } as IPushRuleCondition<ConditionKind.RoomMemberCount>,
                    {
                        kind: ConditionKind.EventMatch,
                        key: "type",
                        pattern: "org.matrix.msc3381.poll.start",
                    } as IPushRuleCondition<ConditionKind.EventMatch>,
                ],
                actions: [PushRuleActionName.DontNotify],
                rule_id: ".org.matrix.msc3930.rule.poll_start_one_to_one",
                default: true,
                enabled: true,
            } as IPushRule;
            const pollStartGroup = {
                conditions: [
                    {
                        kind: ConditionKind.EventMatch,
                        key: "type",
                        pattern: "org.matrix.msc3381.poll.start",
                    },
                ],
                actions: [PushRuleActionName.Notify],
                rule_id: ".org.matrix.msc3930.rule.poll_start",
                default: true,
                enabled: true,
            } as IPushRule;
            const pollEndOneToOne = {
                conditions: [
                    {
                        kind: ConditionKind.RoomMemberCount,
                        is: "2",
                    },
                    {
                        kind: ConditionKind.EventMatch,
                        key: "type",
                        pattern: "org.matrix.msc3381.poll.end",
                    },
                ],
                actions: [
                    PushRuleActionName.Notify,
                    { set_tweak: TweakName.Highlight, value: false },
                    { set_tweak: TweakName.Sound, value: "default" },
                ],
                rule_id: ".org.matrix.msc3930.rule.poll_end_one_to_one",
                default: true,
                enabled: true,
            } as IPushRule;

            const setPushRuleMock = (rules: IPushRule[] = []): void => {
                const combinedRules = {
                    ...pushRules,
                    global: {
                        ...pushRules.global,
                        underride: [...pushRules.global.underride!, ...rules],
                    },
                };
                mockClient.getPushRules.mockClear().mockResolvedValue(combinedRules);
                mockClient.pushRules = combinedRules;
            };

            // ".m.rule.room_one_to_one" and ".m.rule.message" have synced rules
            it("succeeds when no synced rules exist for user", async () => {
                await getComponentAndWait();
                const section = "vector_global";

                const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);

                const offToggle = oneToOneRuleElement.querySelector('input[type="radio"]')!;
                fireEvent.click(offToggle);

                await flushPromises();

                // didnt attempt to update any non-existant rules
                expect(mockClient.setPushRuleActions).toHaveBeenCalledTimes(1);

                // no error
                expect(
                    within(oneToOneRuleElement).queryByText(
                        "An error occurred when updating your notification preferences. Please try to toggle your option again.",
                    ),
                ).not.toBeInTheDocument();
            });

            it("updates synced rules when they exist for user", async () => {
                setPushRuleMock([pollStartOneToOne, pollStartGroup]);
                await getComponentAndWait();
                const section = "vector_global";
                const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);

                const offToggle = oneToOneRuleElement.querySelector('input[type="radio"]')!;
                fireEvent.click(offToggle);

                await flushPromises();

                // updated synced rule
                expect(mockClient.setPushRuleActions).toHaveBeenCalledWith(
                    "global",
                    "underride",
                    oneToOneRule.rule_id,
                    [PushRuleActionName.DontNotify],
                );
                expect(mockClient.setPushRuleActions).toHaveBeenCalledWith(
                    "global",
                    "underride",
                    pollStartOneToOne.rule_id,
                    [PushRuleActionName.DontNotify],
                );
                // only called for parent rule and one existing synced rule
                expect(mockClient.setPushRuleActions).toHaveBeenCalledTimes(2);

                // no error
                expect(
                    within(oneToOneRuleElement).queryByText(
                        "An error occurred when updating your notification preferences. Please try to toggle your option again.",
                    ),
                ).not.toBeInTheDocument();
            });

            it("does not update synced rules when main rule update fails", async () => {
                setPushRuleMock([pollStartOneToOne]);
                await getComponentAndWait();
                const section = "vector_global";
                const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);
                // have main rule update fail
                mockClient.setPushRuleActions.mockRejectedValue("oups");

                const offToggle = oneToOneRuleElement.querySelector('input[type="radio"]')!;
                await act(() => {
                    fireEvent.click(offToggle);
                });

                await flushPromises();

                expect(mockClient.setPushRuleActions).toHaveBeenCalledWith(
                    "global",
                    "underride",
                    oneToOneRule.rule_id,
                    [PushRuleActionName.DontNotify],
                );
                // only called for parent rule
                expect(mockClient.setPushRuleActions).toHaveBeenCalledTimes(1);

                expect(
                    within(oneToOneRuleElement).getByText(
                        "An error occurred when updating your notification preferences. Please try to toggle your option again.",
                    ),
                ).toBeInTheDocument();
            });

            it("sets the UI toggle to rule value when no synced rule exist for the user", async () => {
                setPushRuleMock([]);
                await getComponentAndWait();
                const section = "vector_global";
                const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);

                // loudest state of synced rules should be the toggle value
                expect(oneToOneRuleElement.querySelector('input[aria-label="On"]')).toBeChecked();
            });

            it("sets the UI toggle to the loudest synced rule value", async () => {
                // oneToOneRule is set to 'On'
                // pollEndOneToOne is set to 'Loud'
                setPushRuleMock([pollStartOneToOne, pollEndOneToOne]);
                await getComponentAndWait();
                const section = "vector_global";
                const oneToOneRuleElement = screen.getByTestId(section + oneToOneRule.rule_id);

                // loudest state of synced rules should be the toggle value
                expect(oneToOneRuleElement.querySelector('input[aria-label="Noisy"]')).toBeChecked();

                const onToggle = oneToOneRuleElement.querySelector('input[aria-label="On"]')!;
                fireEvent.click(onToggle);

                await flushPromises();

                // called for all 3 rules
                expect(mockClient.setPushRuleActions).toHaveBeenCalledTimes(3);
                const expectedActions = [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight, value: false }];
                expect(mockClient.setPushRuleActions).toHaveBeenCalledWith(
                    "global",
                    "underride",
                    oneToOneRule.rule_id,
                    expectedActions,
                );
                expect(mockClient.setPushRuleActions).toHaveBeenCalledWith(
                    "global",
                    "underride",
                    pollStartOneToOne.rule_id,
                    expectedActions,
                );
                expect(mockClient.setPushRuleActions).toHaveBeenCalledWith(
                    "global",
                    "underride",
                    pollEndOneToOne.rule_id,
                    expectedActions,
                );
            });
        });

        describe("mention rules", () => {
            const section = "vector_mentions";
            const updateError =
                "An error occurred when updating your notification preferences. Please try to toggle your option again.";

            const setPushRuleMock = (rules: IPushRules): void => {
                mockClient.getPushRules.mockClear().mockResolvedValue(rules);
                mockClient.pushRules = rules;
            };

            /**
             * Replace rules in the fixture by rule id, and drop the given rule ids,
             * as a server that no longer serves the legacy rules would.
             */
            const withRules = (replacements: IPushRule[] = [], dropRuleIds: string[] = []): IPushRules => {
                const apply = (rules: IPushRule[] = []): IPushRule[] =>
                    rules
                        .filter((rule) => !dropRuleIds.includes(rule.rule_id))
                        .map((rule) => replacements.find((r) => r.rule_id === rule.rule_id) ?? rule);
                return {
                    ...pushRules,
                    global: {
                        ...pushRules.global,
                        content: apply(pushRules.global.content),
                        override: apply(pushRules.global.override),
                    },
                };
            };

            beforeEach(() => {
                mockClient.setPushRuleEnabled.mockReset().mockResolvedValue({});
            });

            it("renders the legacy mention rules while the server serves them", async () => {
                await getComponentAndWait();

                const mentionsSection = screen.getByTestId(`notif-section-${section}`);
                // user name, @room, display name and keywords
                expect(mentionsSection.querySelectorAll("fieldset")).toHaveLength(4);

                const userNameElement = screen.getByTestId(section + RuleId.ContainsUserName);
                expect(within(userNameElement).getByText("@mentions and replies")).toBeInTheDocument();
                expect(userNameElement.querySelector('input[aria-label="Noisy"]')).toBeChecked();

                const roomNotifElement = screen.getByTestId(section + RuleId.AtRoomNotification);
                expect(within(roomNotifElement).getByText("@room mentions")).toBeInTheDocument();
                expect(roomNotifElement.querySelector('input[aria-label="Noisy"]')).toBeChecked();

                const displayNameElement = screen.getByTestId(section + RuleId.ContainsDisplayName);
                expect(within(displayNameElement).getByText("Messages containing my display name")).toBeInTheDocument();
                expect(displayNameElement.querySelector('input[aria-label="Noisy"]')).toBeChecked();

                // the intentional rules are synced rules of the legacy rows, not rows of their own
                expect(screen.queryByTestId(section + RuleId.IsUserMention)).not.toBeInTheDocument();
                expect(screen.queryByTestId(section + RuleId.IsRoomMention)).not.toBeInTheDocument();
            });

            it("shows the loudest state when a legacy rule and its intentional rule disagree", async () => {
                // legacy rules off, intentional rules still loud
                setPushRuleMock(
                    withRules([
                        { ...containsUserNameRule, enabled: false },
                        { ...roomNotifRule, enabled: false },
                    ]),
                );
                await getComponentAndWait();

                const userNameElement = screen.getByTestId(section + RuleId.ContainsUserName);
                expect(userNameElement.querySelector('input[aria-label="Noisy"]')).toBeChecked();
                const roomNotifElement = screen.getByTestId(section + RuleId.AtRoomNotification);
                expect(roomNotifElement.querySelector('input[aria-label="Noisy"]')).toBeChecked();
            });

            it("updates the intentional rules along with the legacy ones", async () => {
                await getComponentAndWait();
                const userNameElement = screen.getByTestId(section + RuleId.ContainsUserName);
                const roomNotifElement = screen.getByTestId(section + RuleId.AtRoomNotification);

                fireEvent.click(userNameElement.querySelector('input[aria-label="On"]')!);
                await flushPromises();
                fireEvent.click(roomNotifElement.querySelector('input[aria-label="Off"]')!);
                await flushPromises();

                // legacy rule first, then its synced intentional rule; the display name rule is separate
                expect(mockClient.setPushRuleActions.mock.calls).toEqual([
                    ["global", "content", RuleId.ContainsUserName, StandardActions.ACTION_NOTIFY],
                    ["global", "override", RuleId.IsUserMention, StandardActions.ACTION_NOTIFY],
                ]);
                expect(mockClient.setPushRuleEnabled.mock.calls).toEqual([
                    ["global", "content", RuleId.ContainsUserName, true],
                    ["global", "override", RuleId.IsUserMention, true],
                    ["global", "override", RuleId.AtRoomNotification, false],
                    ["global", "override", RuleId.IsRoomMention, false],
                ]);
                expect(within(userNameElement).queryByText(updateError)).not.toBeInTheDocument();
                expect(within(roomNotifElement).queryByText(updateError)).not.toBeInTheDocument();
            });

            describe("when the server stops serving the legacy rules while the page is open", () => {
                const expectIntentionalRows = (): void => {
                    expect(screen.getByTestId(section + RuleId.IsUserMention)).toBeInTheDocument();
                    expect(screen.getByTestId(section + RuleId.IsRoomMention)).toBeInTheDocument();
                    for (const ruleId of legacyMentionRuleIds) {
                        expect(screen.queryByTestId(section + ruleId)).not.toBeInTheDocument();
                    }
                    expect(screen.queryByText(updateError)).not.toBeInTheDocument();
                };

                it("switches to the intentional rules after a write the server still accepts", async () => {
                    await getComponentAndWait();
                    const userNameElement = screen.getByTestId(section + RuleId.ContainsUserName);
                    // the next read comes back without the legacy rules; writes to them are still
                    // accepted and ignored, as Synapse does today
                    setPushRuleMock(withRules([{ ...isUserMentionRule, enabled: false }], legacyMentionRuleIds));

                    fireEvent.click(userNameElement.querySelector('input[aria-label="Off"]')!);
                    await flushPromises();

                    expect(mockClient.setPushRuleEnabled.mock.calls).toEqual([
                        ["global", "content", RuleId.ContainsUserName, false],
                        ["global", "override", RuleId.IsUserMention, false],
                    ]);
                    expectIntentionalRows();
                    const userMentionElement = screen.getByTestId(section + RuleId.IsUserMention);
                    expect(userMentionElement.querySelector('input[aria-label="Off"]')).toBeChecked();
                });

                it("recovers when the server rejects the write to the legacy rule", async () => {
                    await getComponentAndWait();
                    const userNameElement = screen.getByTestId(section + RuleId.ContainsUserName);
                    // as Synapse will once it rejects writes to rules it does not serve
                    setPushRuleMock(withRules([], legacyMentionRuleIds));
                    mockClient.setPushRuleEnabled.mockRejectedValueOnce(
                        new MatrixError({ errcode: "M_NOT_FOUND", error: "Unknown rule" }, 404),
                    );

                    fireEvent.click(userNameElement.querySelector('input[aria-label="Off"]')!);
                    await flushPromises();

                    // the failed write stopped there, and the page re-read the rules
                    expect(mockClient.setPushRuleEnabled.mock.calls).toEqual([
                        ["global", "content", RuleId.ContainsUserName, false],
                    ]);
                    expectIntentionalRows();

                    // the next attempt only writes the intentional rule
                    const userMentionElement = screen.getByTestId(section + RuleId.IsUserMention);
                    setPushRuleMock(withRules([{ ...isUserMentionRule, enabled: false }], legacyMentionRuleIds));
                    fireEvent.click(userMentionElement.querySelector('input[aria-label="Off"]')!);
                    await flushPromises();

                    expect(mockClient.setPushRuleEnabled.mock.calls).toEqual([
                        ["global", "content", RuleId.ContainsUserName, false],
                        ["global", "override", RuleId.IsUserMention, false],
                    ]);
                    expect(userMentionElement.querySelector('input[aria-label="Off"]')).toBeChecked();
                    expect(within(userMentionElement).queryByText(updateError)).not.toBeInTheDocument();
                });
            });

            describe("when the server does not serve the legacy rules", () => {
                beforeEach(() => {
                    setPushRuleMock(withRules([], legacyMentionRuleIds));
                });

                it("renders the intentional mention rules instead", async () => {
                    await getComponentAndWait();

                    const mentionsSection = screen.getByTestId(`notif-section-${section}`);
                    // user mentions, @room mentions and keywords
                    expect(mentionsSection.querySelectorAll("fieldset")).toHaveLength(3);

                    const userMentionElement = screen.getByTestId(section + RuleId.IsUserMention);
                    expect(within(userMentionElement).getByText("@mentions and replies")).toBeInTheDocument();
                    expect(userMentionElement.querySelector('input[aria-label="Noisy"]')).toBeChecked();

                    const roomMentionElement = screen.getByTestId(section + RuleId.IsRoomMention);
                    expect(within(roomMentionElement).getByText("@room mentions")).toBeInTheDocument();
                    expect(roomMentionElement.querySelector('input[aria-label="Noisy"]')).toBeChecked();

                    for (const ruleId of legacyMentionRuleIds) {
                        expect(screen.queryByTestId(section + ruleId)).not.toBeInTheDocument();
                    }
                    expect(screen.queryByText("Messages containing my display name")).not.toBeInTheDocument();
                });

                it("only writes the intentional rules", async () => {
                    await getComponentAndWait();
                    const userMentionElement = screen.getByTestId(section + RuleId.IsUserMention);
                    const roomMentionElement = screen.getByTestId(section + RuleId.IsRoomMention);

                    fireEvent.click(userMentionElement.querySelector('input[aria-label="On"]')!);
                    await flushPromises();
                    fireEvent.click(roomMentionElement.querySelector('input[aria-label="Off"]')!);
                    await flushPromises();

                    expect(mockClient.setPushRuleActions.mock.calls).toEqual([
                        ["global", "override", RuleId.IsUserMention, StandardActions.ACTION_NOTIFY],
                    ]);
                    expect(mockClient.setPushRuleEnabled.mock.calls).toEqual([
                        ["global", "override", RuleId.IsUserMention, true],
                        ["global", "override", RuleId.IsRoomMention, false],
                    ]);
                    expect(within(userMentionElement).queryByText(updateError)).not.toBeInTheDocument();
                    expect(within(roomMentionElement).queryByText(updateError)).not.toBeInTheDocument();
                });
            });
        });
    });

    describe("keywords", () => {
        // keywords rule is not a real rule, but controls actions on keywords content rules
        const keywordsRuleId = "_keywords";
        it("updates individual keywords content rules when keywords rule is toggled", async () => {
            await getComponentAndWait();
            const section = "vector_mentions";

            fireEvent.click(within(screen.getByTestId(section + keywordsRuleId)).getByLabelText("Off"));

            expect(mockClient.setPushRuleEnabled).toHaveBeenCalledWith("global", "content", bananaRule.rule_id, false);

            await flushPromises();

            fireEvent.click(within(screen.getByTestId(section + keywordsRuleId)).getByLabelText("Noisy"));

            expect(mockClient.setPushRuleActions).toHaveBeenCalledWith(
                "global",
                "content",
                bananaRule.rule_id,
                StandardActions.ACTION_HIGHLIGHT_DEFAULT_SOUND,
            );
        });

        it("renders an error when updating keywords fails", async () => {
            await getComponentAndWait();
            const section = "vector_mentions";

            mockClient.setPushRuleEnabled.mockRejectedValueOnce("oups");

            await act(() => {
                fireEvent.click(within(screen.getByTestId(section + keywordsRuleId)).getByLabelText("Off"));
            });

            await flushPromises();

            const rule = screen.getByTestId(section + keywordsRuleId);

            expect(
                within(rule).getByText(
                    "An error occurred when updating your notification preferences. Please try to toggle your option again.",
                ),
            ).toBeInTheDocument();
        });

        it("adds a new keyword", async () => {
            await getComponentAndWait();

            await userEvent.type(screen.getByLabelText("Keyword"), "jest");
            expect(screen.getByLabelText("Keyword")).toHaveValue("jest");

            fireEvent.click(screen.getByText("Add"));

            expect(mockClient.addPushRule).toHaveBeenCalledWith("global", PushRuleKind.ContentSpecific, "jest", {
                actions: [PushRuleActionName.Notify, { set_tweak: "highlight", value: false }],
                pattern: "jest",
            });
        });

        it("adds a keyword that starts with a dot", async () => {
            await getComponentAndWait();

            await userEvent.type(screen.getByLabelText("Keyword"), ".jest");

            fireEvent.click(screen.getByText("Add"));

            // The homeserver rejects a rule id beginning with a dot, so only the pattern keeps it.
            expect(mockClient.addPushRule).toHaveBeenCalledWith("global", PushRuleKind.ContentSpecific, "jest", {
                actions: [PushRuleActionName.Notify, { set_tweak: "highlight", value: false }],
                pattern: ".jest",
            });
        });

        it("adds a new keyword with same actions as existing rules when keywords rule is off", async () => {
            const offContentRule = {
                ...bananaRule,
                enabled: false,
                actions: [PushRuleActionName.Notify],
            };
            const pushRulesWithContentOff = {
                global: {
                    ...pushRules.global,
                    content: [offContentRule],
                },
            };
            mockClient.pushRules = pushRulesWithContentOff;
            mockClient.getPushRules.mockClear().mockResolvedValue(pushRulesWithContentOff);

            await getComponentAndWait();

            const keywords = screen.getByTestId("vector_mentions_keywords");

            expect(within(keywords).getByLabelText("Off")).toBeChecked();

            await userEvent.type(screen.getByLabelText("Keyword"), "jest");
            expect(screen.getByLabelText("Keyword")).toHaveValue("jest");

            fireEvent.click(screen.getByText("Add"));

            expect(mockClient.addPushRule).toHaveBeenCalledWith("global", PushRuleKind.ContentSpecific, "jest", {
                actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight, value: false }],
                pattern: "jest",
            });
        });

        it("removes keyword", async () => {
            await getComponentAndWait();

            await userEvent.type(screen.getByLabelText("Keyword"), "jest");

            const keyword = screen.getByText("banana");

            fireEvent.click(within(keyword.parentElement!).getByLabelText("Remove"));

            expect(mockClient.deletePushRule).toHaveBeenCalledWith("global", PushRuleKind.ContentSpecific, "banana");

            await flushPromises();
        });
    });

    describe("clear all notifications", () => {
        it("clears all notifications", async () => {
            const room = new Room("room123", mockClient, "@alice:example.org");
            mockClient.getRooms.mockReset().mockReturnValue([room]);

            const message = mkMessage({
                event: true,
                room: "room123",
                user: "@alice:example.org",
                ts: 1,
            });
            await room.addLiveEvents([message], { addToState: true });

            const { container } = await getComponentAndWait();
            const clearNotificationEl = getByTestId(container, "clear-notifications");

            fireEvent.click(clearNotificationEl);

            expect(clearNotificationEl.className).toContain("mx_AccessibleButton_disabled");
            await waitFor(() => expect(clearNotificationEl.className).not.toContain("mx_AccessibleButton_disabled"));
            expect(mockClient.sendReadReceipt).toHaveBeenCalled();
        });
    });
});
