/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// jsdom, as happy-dom gives iframes no window
// @vitest-environment jsdom

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "test-utils-rtl";

import IntegrationManager from "./IntegrationManager";
import * as ScalarMessaging from "../../../ScalarMessaging";

vi.mock("../../../ScalarMessaging", () => ({
    startListening: vi.fn(),
    stopListening: vi.fn(),
}));

const URL = "https://integrations.example.org/manager/?room_id=!room:example.org";
const ROOM_ID = "!room:example.org";

describe("IntegrationManager", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    function getManagerWindow(): Window {
        const iframe = screen.getByTitle("Integration manager") as HTMLIFrameElement;
        return iframe.contentWindow!;
    }

    it("should handle requests from its iframe, about the room it was opened for, while shown", () => {
        const { unmount } = render(<IntegrationManager url={URL} roomId={ROOM_ID} onFinished={vi.fn()} />);
        const managerWindow = getManagerWindow();

        expect(ScalarMessaging.startListening).toHaveBeenCalledWith({
            window: managerWindow,
            origin: "https://integrations.example.org",
            roomId: ROOM_ID,
        });
        expect(ScalarMessaging.stopListening).not.toHaveBeenCalled();

        unmount();
        expect(ScalarMessaging.stopListening).toHaveBeenCalledWith(managerWindow);
    });

    it("should not handle requests without a room", () => {
        render(<IntegrationManager url={URL} onFinished={vi.fn()} />);
        expect(ScalarMessaging.startListening).not.toHaveBeenCalled();
    });

    it("should not handle requests while loading", () => {
        render(<IntegrationManager loading={true} roomId={ROOM_ID} onFinished={vi.fn()} />);
        expect(ScalarMessaging.startListening).not.toHaveBeenCalled();
    });

    it("should not handle requests when it could not connect", () => {
        render(<IntegrationManager connected={false} url={URL} roomId={ROOM_ID} onFinished={vi.fn()} />);
        expect(ScalarMessaging.startListening).not.toHaveBeenCalled();
    });
});
