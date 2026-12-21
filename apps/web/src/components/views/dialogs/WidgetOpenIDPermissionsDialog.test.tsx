/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render } from "test-utils-rtl";
import { Widget, WidgetKind } from "matrix-widget-api";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { stubClient } from "test-utils";
import WidgetOpenIDPermissionsDialog from "./WidgetOpenIDPermissionsDialog";
import { ElementWidget } from "../../../stores/widgets/WidgetMessaging";
import { WidgetType } from "../../../widgets/WidgetType";

vi.mock("react-focus-lock");

describe("WidgetOpenIDPermissionsDialog", () => {
    const mockWidget = new Widget({
        id: "test-widget",
        creatorUserId: "@alice:example.org",
        type: "m.custom",
        name: "Test Widget",
        url: "https://imawidget",
    });

    const onFinished = vi.fn();

    beforeEach(() => {
        stubClient();
        onFinished.mockClear();
    });

    it("should render", () => {
        const dialog = render(
            <WidgetOpenIDPermissionsDialog widget={mockWidget} widgetKind={WidgetKind.Room} onFinished={onFinished} />,
        );

        expect(dialog.getByText("Allow this widget to verify your identity")).toBeInTheDocument();
        expect(dialog.asFragment()).toMatchSnapshot();
    });

    it("should show the site the widget's data points it at", () => {
        const widget = new Widget({
            id: "test-widget",
            creatorUserId: "@alice:example.org",
            type: "m.custom",
            url: "https://$domain/widget?room=$matrix_room_id",
            data: { domain: "widget.example" },
        });
        const dialog = render(
            <WidgetOpenIDPermissionsDialog widget={widget} widgetKind={WidgetKind.Room} onFinished={onFinished} />,
        );

        expect(dialog.getByText("https://widget.example/widget")).toBeInTheDocument();
    });

    it("should show the conference server of a Jitsi widget", () => {
        const widget = new ElementWidget({
            id: "jitsi",
            creatorUserId: "@alice:example.org",
            type: WidgetType.JITSI.preferred,
            url: "https://unused.example",
            data: { domain: "jitsi.example", conferenceId: "Conference", auth: "openidtoken-jwt" },
        });
        const dialog = render(
            <WidgetOpenIDPermissionsDialog widget={widget} widgetKind={WidgetKind.Room} onFinished={onFinished} />,
        );

        expect(dialog.getByText("jitsi.example")).toBeInTheDocument();
    });
});
