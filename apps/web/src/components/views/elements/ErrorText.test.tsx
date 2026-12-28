/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, expect, it } from "vitest";
import { render } from "test-utils-rtl";

import { ErrorText } from "./ErrorText";

describe("ErrorText", () => {
    it("renders its content in a pre element", () => {
        const { container } = render(<ErrorText>{"Error: something\n  went wrong"}</ErrorText>);
        const pre = container.querySelector("pre.mx_ErrorText");
        expect(pre).not.toBeNull();
        expect(pre!.textContent).toBe("Error: something\n  went wrong");
    });
});
