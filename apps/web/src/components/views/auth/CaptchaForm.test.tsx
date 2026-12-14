/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "test-utils-rtl";

import CaptchaForm from "./CaptchaForm";

describe("<CaptchaForm />", () => {
    const onCaptchaResponse = vi.fn();
    let grecaptcha: NonNullable<typeof window.grecaptcha>;

    beforeEach(() => {
        grecaptcha = {
            render: vi.fn().mockReturnValue("widget-id"),
            reset: vi.fn(),
            isReady: vi.fn().mockReturnValue(true),
        };
    });

    afterEach(() => {
        delete window.grecaptcha;
        delete window.mxOnRecaptchaLoaded;
        vi.clearAllMocks();
    });

    it("renders the captcha when reCAPTCHA has already loaded, and resets it when unmounted", () => {
        window.grecaptcha = grecaptcha;

        const { unmount } = render(<CaptchaForm sitePublicKey="public-key" onCaptchaResponse={onCaptchaResponse} />);

        expect(grecaptcha.render).toHaveBeenCalledWith("mx_recaptcha", {
            sitekey: "public-key",
            callback: onCaptchaResponse,
        });

        unmount();
        expect(grecaptcha.reset).toHaveBeenCalledWith("widget-id");
    });

    it("loads reCAPTCHA and renders the captcha once it has loaded", () => {
        const { container } = render(<CaptchaForm sitePublicKey="public-key" onCaptchaResponse={onCaptchaResponse} />);

        expect(container.querySelector("script")?.getAttribute("src")).toContain("https://www.recaptcha.net/");

        window.grecaptcha = grecaptcha;
        act(() => window.mxOnRecaptchaLoaded!());

        expect(grecaptcha.render).toHaveBeenCalledWith("mx_recaptcha", expect.anything());
    });

    it("shows an error if the server supplied no public key", () => {
        window.grecaptcha = grecaptcha;

        render(<CaptchaForm sitePublicKey="" onCaptchaResponse={onCaptchaResponse} />);

        expect(
            screen.getByText("This server has not supplied enough information for Recaptcha authentication"),
        ).toBeInTheDocument();
        expect(grecaptcha.render).not.toHaveBeenCalled();
    });
});
