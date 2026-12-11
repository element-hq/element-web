/*
 * Copyright 2026 Rick van Hattem
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE in the repository root for full details.
 */

/** A number or code found in a text. */
export interface CopyableCode {
    /** The text to copy: the digits without separators, or a code with letters as written. */
    code: string;
    /** Where the code starts in the text. */
    start: number;
    /** Where the code ends in the text, separators included. */
    end: number;
}

/**
 * Letters that make digits next to them part of a word, such as "v1234" or "1234AB". Chinese, Japanese and Korean are
 * left out, because they put no space between a word and a number.
 */
const WORD_LETTERS = String.raw`\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}`;

/** Rejects a match inside a word, a longer number, a decimal, a date, a time, a phone number, a path or an ID. */
const NOT_AFTER = String.raw`(?<![${WORD_LETTERS}\p{N}_.,/+#@-]|\d[ :])`;
const NOT_BEFORE = String.raw`(?![${WORD_LETTERS}\p{N}_]|[.:/-][${WORD_LETTERS}\p{N}]|,\d| \d)`;

/** Two groups of 3 or 4 capitals and digits with at least one of each, such as "A2B-D3F" or "7KQ2-M4XP". */
const LETTER_CODE = String.raw`(?=[A-Z-]*\d)(?=[\d-]*[A-Z])(?:[A-Z\d]{3}-[A-Z\d]{3}|[A-Z\d]{4}-[A-Z\d]{4})`;
/** A ticket number such as "WEB-1234". */
const TICKET = String.raw`[A-Z]{2,10}-\d{3,8}`;
/** 4 to 8 digits, or two groups of 3 or 4 digits, such as "123-456" or "1234 5678". */
const DIGITS = String.raw`\d{3}[ -]\d{3}|\d{4}[ -]\d{4}|\d{4,8}`;
/** The digits of a code from Google, such as "G-482913". The prefix is not part of the code. */
const GOOGLE_DIGITS = String.raw`(?<=(?<![${WORD_LETTERS}\p{N}_-])G-)\d{6}`;

const CODE_PATTERN = new RegExp(
    `(?:${NOT_AFTER}(?:${LETTER_CODE}|${TICKET}|${DIGITS})|${GOOGLE_DIGITS})${NOT_BEFORE}`,
    "gu",
);

/**
 * Finds the numbers and codes in a text that are likely to be copied, such as a two-factor login code, an order number
 * or a ticket number.
 *
 * Only the shape of the code counts and not the words around it, so this works in every language.
 *
 * @param text - the plain text to search
 * @returns the codes in the order of the text
 */
export function findCopyableCodes(text: string): CopyableCode[] {
    return Array.from(text.matchAll(CODE_PATTERN), ({ 0: match, index }) => ({
        code: /[A-Z]/.test(match) ? match : match.replace(/[ -]/g, ""),
        start: index,
        end: index + match.length,
    }));
}
