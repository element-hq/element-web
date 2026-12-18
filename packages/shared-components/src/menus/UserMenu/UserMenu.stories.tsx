/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import React, { type JSX } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { UserMenuView, type UserMenuViewSnapshot, type UserMenuViewActions } from "./UserMenu";
import avatarUrl from "../../../static/element.png";
import { MockViewModel, useMockedViewModel } from "../../core/viewmodel";
import { withViewDocs } from "../../../.storybook/withViewDocs";
import { type SetStatusViewSnapshot } from "../..";

class MockSetStatusViewModel extends MockViewModel<SetStatusViewSnapshot> {
    public setStatus = fn();
    public clearStatus = fn();
}

const UserMenuWrapperImpl = (snapshot: UserMenuViewSnapshot): JSX.Element => {
    const vm = useMockedViewModel<UserMenuViewSnapshot, UserMenuViewActions>(snapshot, {
        setOpen: fn(),
        createAccount: fn(),
        signIn: fn(),
        linkNewDevice: fn(),
        openFeedback: fn(),
        openHomePage: fn(),
        openSecurity: fn(),
        openSettings: fn(),
        clearStatus: fn(),
    });

    return <UserMenuView vm={vm} />;
};

const UserMenuWrapper = withViewDocs(UserMenuWrapperImpl, UserMenuView);

const meta = preview.meta({
    title: "Menus/UserMenu",
    component: UserMenuWrapper,
    tags: ["autodocs"],
    args: {
        open: false,
        avatarUrl,
        displayName: "Sally Sanderson",
        userId: "@person-name:homeserver.com",
        expanded: true,
        actions: {
            linkNewDevice: true,
            openSecurity: true,
            openFeedback: true,
            openSettings: true,
        },
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/rTaQE2nIUSLav4Tg3nozq7/Compound-Web-Components?node-id=11583-3479&t=DwFpi7Zlq9uJr1SQ-0",
        },
    },
});

export const Default = meta.story({
    args: {
        setStatusViewModel: new MockSetStatusViewModel({}),
    },
});

export const LongerName = meta.story({
    args: {
        displayName: "Sally Sanderson with a longer name",
        setStatusViewModel: new MockSetStatusViewModel({}),
    },
});

// Rules needed for any story where the menu is open, for the reasons
// given in each rule.
const MENU_OPEN_A11Y_RULES = [
    {
        // Menu contains a header which is invalid
        id: "aria-required-children",
        enabled: false,
    },
    {
        // Menu pops open by default
        id: "aria-hidden-focus",
        enabled: false,
    },
];

export const Open = meta.story({
    args: {
        open: true,
        displayName: "Sally Sanderson with a longer name",
        userId: "@person-name:homeserver.com",
        expanded: true,
        showAvatar: true,
        setStatusViewModel: new MockSetStatusViewModel({}),
    },
    parameters: {
        a11y: {
            /*
             * Axe's context parameter
             * See https://github.com/dequelabs/axe-core/blob/develop/doc/API.md#context-parameter
             * to learn more.
             */
            config: {
                rules: MENU_OPEN_A11Y_RULES,
            },
        },
    },
    // Only used for playwright tests for the menu.
    // Steals focus if actually opened on the storybook page
    tags: ["!dev", "!autodocs"],
});

export const OpenVeryLongName = meta.story({
    args: {
        open: true,
        displayName: "Sally Sanderandersonanonanonabibblybobblywooblywobblynobblynom with a name with a very long word",
        userId: "@person-whose-username-some-might-consider-to-be-a-little-overly-long-although-thats-their-choice-and-we-must-respect-it:homeserver.com",
        expanded: true,
        showAvatar: true,
        setStatusViewModel: new MockSetStatusViewModel({}),
    },
    parameters: {
        a11y: {
            config: {
                rules: MENU_OPEN_A11Y_RULES,
            },
        },
    },
    // Only used for playwright tests for the menu.
    // Steals focus if actually opened on the storybook page
    tags: ["!dev", "!autodocs"],
});

export const Condensed = meta.story({
    args: {
        displayName: "Sally Sanderson with a longer name",
        expanded: false,
        setStatusViewModel: new MockSetStatusViewModel({}),
    },
});

export const NoAvatar = meta.story({
    args: {
        displayName: "Sally Sanderson",
        userId: "@person-name:homeserver.com",
        expanded: true,
        open: true,
        showAvatar: false,
        setStatusViewModel: new MockSetStatusViewModel({}),
    },
    parameters: Open.input.parameters,
});

export const Guest = meta.story({
    args: {
        displayName: "Guest",
        userId: "@guest:attendees.example.org",
        showAvatar: false,
        setStatusViewModel: new MockSetStatusViewModel({}),
        showUserStatus: false,
        actions: {
            createAccount: true,
            signIn: true,
            openHomePage: true,
            openFeedback: true,
            openSettings: true,
        },
    },
});

export const GuestOpen = meta.story({
    args: {
        ...Guest.input.args,
        open: true,
    },
    parameters: {
        a11y: {
            /*
             * Axe's context parameter
             * See https://github.com/dequelabs/axe-core/blob/develop/doc/API.md#context-parameter
             * to learn more.
             */
            config: {
                rules: MENU_OPEN_A11Y_RULES,
            },
        },
    },
    // Only used for playwright tests for the menu.
    // Steals focus if actually opened on the storybook page
    tags: ["!dev", "!autodocs"],
});

export const WithStatus = meta.story({
    args: {
        userStatus: {
            emoji: "🐹",
            text: "On the wheel",
        },
        setStatusViewModel: new MockSetStatusViewModel({}),
    },
});

export const WithStatusOpen = meta.story({
    args: {
        open: true,
        userStatus: {
            emoji: "🐹",
            text: "On the wheel",
        },
        setStatusViewModel: new MockSetStatusViewModel({
            userStatus: {
                emoji: "🐹",
                text: "On the wheel",
            },
        }),
    },
    parameters: {
        a11y: {
            config: {
                rules: MENU_OPEN_A11Y_RULES,
            },
        },
    },
});

export const WithStatusDropdownOpen = meta.story({
    args: {
        open: true,
        setStatusViewModel: new MockSetStatusViewModel({}),
    },
    parameters: {
        a11y: {
            config: {
                rules: MENU_OPEN_A11Y_RULES,
            },
        },
    },
    play: async ({ canvasElement }) => {
        const body = within(canvasElement.ownerDocument.body);
        await userEvent.click(await body.findByRole("menuitem", { name: "What's your status?" }));
        const statusMenu = await body.findByRole("menu", { name: "What's your status?" });
        // The menu fades in after it's positioned, so wait for it to become visible
        await waitFor(() => expect(statusMenu).toBeVisible());
    },
});
