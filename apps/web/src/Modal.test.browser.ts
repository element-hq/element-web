/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import "@vector-im/compound-design-tokens/assets/web/css/compound-design-tokens.css";
import "../res/css/_common.pcss";

// The browser tests run with `prefers-reduced-motion: reduce`, see vitest.config.ts
describe("A dialog whose background click is blocked, with reduced motion", () => {
    let border: HTMLElement;

    beforeEach(() => {
        document.body.innerHTML = `
            <div class="mx_Dialog_wrapper">
                <div class="mx_Dialog_border"><div class="mx_Dialog">Hello</div></div>
            </div>
        `;
        border = document.querySelector<HTMLElement>(".mx_Dialog_border")!;
    });

    afterEach(() => {
        document.body.innerHTML = "";
    });

    /** Pulse the dialog and freeze the animation at the given fraction of its duration. */
    function pulseTo(progress: number): CSSStyleDeclaration {
        border.classList.add("mx_Dialog_borderPulse");
        const [animation] = border.getAnimations();
        animation.pause();
        animation.currentTime = Number(animation.effect!.getComputedTiming().duration) * progress;
        return getComputedStyle(border);
    }

    it("is highlighted by an outline, without moving", () => {
        expect(matchMedia("(prefers-reduced-motion: reduce)").matches).toBe(true);
        border.style.color = "var(--cpd-color-border-interactive-hovered)";
        const highlightColor = getComputedStyle(border).color;

        const style = pulseTo(0.5);

        expect([style.outlineStyle, style.outlineWidth, style.outlineColor]).toEqual(["solid", "3px", highlightColor]);
        expect(style.transform).toBe("none");
    });

    it("fades from the outline the dialog already has", () => {
        border.style.outline = "1px solid rgb(1, 2, 3)";

        const style = pulseTo(0);

        expect([style.outlineStyle, style.outlineWidth, style.outlineColor]).toEqual(["solid", "1px", "rgb(1, 2, 3)"]);
    });

    it("fires animationend, which Modal relies on to remove the pulse class", async () => {
        const ended = new Promise((resolve) => border.addEventListener("animationend", resolve, { once: true }));

        pulseTo(0.5);
        border.getAnimations()[0].finish();

        await expect(ended).resolves.toBeInstanceOf(AnimationEvent);
    });
});
