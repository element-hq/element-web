/*
 * Copyright 2026 Rick van Hattem
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE in the repository root for full details.
 */

import { describe, expect, it } from "vitest";

import { findCopyableCodes } from "./copyableCodes";

const codesIn = (text: string): string[] => findCopyableCodes(text).map(({ code }) => code);

describe("findCopyableCodes", () => {
    it.each([
        ["Your verification code is 482913.", ["482913"]],
        ["G-482913 is your Google verification code.", ["482913"]],
        ["Your WhatsApp code: 123-456", ["123456"]],
        ["Je code is 482 913, geldig tot 2026", ["482913", "2026"]],
        ["Use 4829-1234 or 4829 1234", ["48291234", "48291234"]],
        ["code:482913", ["482913"]],
        ["PIN=4829", ["4829"]],
        ["(4829)", ["4829"]],
        ["4829", ["4829"]],
        ["48291375", ["48291375"]],
        ["Ваш код: 4829", ["4829"]],
        ["رمز التحقق 482913", ["482913"]],
        ["验证码：482913，5分钟内有效", ["482913"]],
        ["認証コードは482913です", ["482913"]],
        ["인증번호는 482913입니다", ["482913"]],
        ["From 2019-2023", ["20192023"]],
        ["482913\n123456", ["482913", "123456"]],
    ])("finds the digits in %j", (text, expected) => {
        expect(codesIn(text)).toEqual(expected);
    });

    it.each([
        ["Code: A2B-D3F", ["A2B-D3F"]],
        ["Use 7KQ2-M4XP to sign in", ["7KQ2-M4XP"]],
        ["See WEB-123 and WEB-36089.", ["WEB-123", "WEB-36089"]],
        ["PROJ-1234: fix the eggs", ["PROJ-1234"]],
    ])("finds the code with letters in %j", (text, expected) => {
        expect(codesIn(text)).toEqual(expected);
    });

    it.each([
        "Your code is 123",
        "Your code is 123456789",
        "Please verify #36089",
        "The meeting is on 2026-12-02",
        "The meeting is on 02-12-2026",
        "The meeting is on 2/12/2026",
        "Call +31 6 12345678",
        "Call 06-12345678",
        "Card 1234 5678 9012 3456",
        "It costs 1234.56 or 1.234,56",
        "Version 1.2.3456",
        "Released v1234",
        "My postcode is 1234AB",
        "The RTX4090 and MSC4197",
        "UTF-8, COVID-19 and READ-ONLY",
        "Licence plate AB-12-CD",
        "Commit fe2459b",
        "123e4567-e89b-12d3-a456-426614174000",
        "2024.txt",
        "@bot-1234:example.org",
        "@1234:example.org",
        "#room-2024:example.org",
        "A2B-D3F-G4H",
        "web-123",
        "",
    ])("finds nothing in %j", (text) => {
        expect(codesIn(text)).toEqual([]);
    });

    it("returns where the code is, including its separator", () => {
        const text = "Je code is 482 913.";
        const [match] = findCopyableCodes(text);
        expect(match).toEqual({ code: "482913", start: 11, end: 18 });
        expect(text.slice(match.start, match.end)).toBe("482 913");
    });
});
