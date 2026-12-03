/*
Copyright 2018-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect } from "vitest";

import QueryMatcher from "./QueryMatcher";

const OBJECTS = [
    { name: "Mel B", nick: "Scary" },
    { name: "Mel C", nick: "Sporty" },
    { name: "Emma", nick: "Baby" },
    { name: "Geri", nick: "Ginger" },
    { name: "Victoria", nick: "Posh" },
];

const NONWORDOBJECTS = [{ name: "B.O.B" }, { name: "bob" }];

describe("QueryMatcher", function () {
    it("Returns results by key", function () {
        const qm = new QueryMatcher(OBJECTS, { keys: ["name"] });
        const results = qm.match("Geri");

        expect(results).toHaveLength(1);
        expect(results[0].name).toBe("Geri");
    });

    it("Returns results by prefix", function () {
        const qm = new QueryMatcher(OBJECTS, { keys: ["name"] });
        const results = qm.match("Ge");

        expect(results).toHaveLength(1);
        expect(results[0].name).toBe("Geri");
    });

    it("Matches case-insensitive", function () {
        const qm = new QueryMatcher(OBJECTS, { keys: ["name"] });
        const results = qm.match("geri");

        expect(results).toHaveLength(1);
        expect(results[0].name).toBe("Geri");
    });

    it("Matches ignoring accents", function () {
        const qm = new QueryMatcher([{ name: "Gëri", foo: 46 }], { keys: ["name"] });
        const results = qm.match("geri");

        expect(results).toHaveLength(1);
        expect(results[0].foo).toBe(46);
    });

    it("Returns multiple results in order of search string appearance", function () {
        const qm = new QueryMatcher(OBJECTS, { keys: ["name", "nick"] });
        const results = qm.match("or");

        expect(results.length).toBe(2);
        expect(results[0].name).toBe("Mel C");
        expect(results[1].name).toBe("Victoria");

        qm.setObjects(OBJECTS.slice().reverse());
        const reverseResults = qm.match("or");

        // should still be in the same order: search string position
        // takes precedence over input order
        expect(reverseResults.length).toBe(2);
        expect(reverseResults[0].name).toBe("Mel C");
        expect(reverseResults[1].name).toBe("Victoria");
    });

    it("Returns results with search string in same place according to key index", function () {
        const objects = [
            { name: "a", first: "hit", second: "miss", third: "miss" },
            { name: "b", first: "miss", second: "hit", third: "miss" },
            { name: "c", first: "miss", second: "miss", third: "hit" },
        ];
        const qm = new QueryMatcher(objects, { keys: ["second", "first", "third"] });
        const results = qm.match("hit");

        expect(results.length).toBe(3);
        expect(results[0].name).toBe("b");
        expect(results[1].name).toBe("a");
        expect(results[2].name).toBe("c");

        qm.setObjects(objects.slice().reverse());

        const reverseResults = qm.match("hit");

        // should still be in the same order: key index
        // takes precedence over input order
        expect(reverseResults.length).toBe(3);
        expect(reverseResults[0].name).toBe("b");
        expect(reverseResults[1].name).toBe("a");
        expect(reverseResults[2].name).toBe("c");
    });

    it("Returns results with search string in same place and key in same place in insertion order", function () {
        const qm = new QueryMatcher(OBJECTS, { keys: ["name"] });
        const results = qm.match("Mel");

        expect(results.length).toBe(2);
        expect(results[0].name).toBe("Mel B");
        expect(results[1].name).toBe("Mel C");

        qm.setObjects(OBJECTS.slice().reverse());

        const reverseResults = qm.match("Mel");

        expect(reverseResults.length).toBe(2);
        expect(reverseResults[0].name).toBe("Mel C");
        expect(reverseResults[1].name).toBe("Mel B");
    });

    it("Returns numeric results in correct order (input pos)", function () {
        // regression test for depending on object iteration order
        const qm = new QueryMatcher([{ name: "123456badger" }, { name: "123456" }], { keys: ["name"] });
        const results = qm.match("123456");

        expect(results.length).toBe(2);
        expect(results[0].name).toBe("123456badger");
        expect(results[1].name).toBe("123456");
    });

    it("Returns numeric results in correct order (query pos)", function () {
        const qm = new QueryMatcher([{ name: "999999123456" }, { name: "123456badger" }], { keys: ["name"] });
        const results = qm.match("123456");

        expect(results.length).toBe(2);
        expect(results[0].name).toBe("123456badger");
        expect(results[1].name).toBe("999999123456");
    });

    it("Returns results by function", function () {
        const qm = new QueryMatcher(OBJECTS, {
            keys: ["name"],
            funcs: [(x) => x.name.replace("Mel", "Emma")],
        });

        const results = qm.match("Emma");
        expect(results.length).toBe(3);
        expect(results[0].name).toBe("Emma");
        expect(results[1].name).toBe("Mel B");
        expect(results[2].name).toBe("Mel C");
    });

    it("Matches words only by default", function () {
        const qm = new QueryMatcher(NONWORDOBJECTS, { keys: ["name"] });

        const results = qm.match("bob");
        expect(results.length).toBe(2);
        expect(results[0].name).toBe("B.O.B");
        expect(results[1].name).toBe("bob");
    });

    it("Matches all chars with words-only off", function () {
        const qm = new QueryMatcher(NONWORDOBJECTS, {
            keys: ["name"],
            shouldMatchWordsOnly: false,
        });

        const results = qm.match("bob");
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe("bob");
    });

    it("Matches letters and numbers from any script with words-only on", function () {
        const qm = new QueryMatcher(
            [{ name: "Спорт (2024)" }, { name: "Новости (2024)" }, { name: "日本語チャット" }],
            {
                keys: ["name"],
            },
        );

        expect(qm.match("новости 2024").map((it) => it.name)).toEqual(["Новости (2024)"]);
        expect(qm.match("チャット").map((it) => it.name)).toEqual(["日本語チャット"]);
    });

    it("Matches objects set after construction", function () {
        const qm = new QueryMatcher<{ name: string }>([], { keys: ["name"] });
        qm.setObjects([{ name: "B.O.B" }]);

        expect(qm.match("bob").map((it) => it.name)).toEqual(["B.O.B"]);
    });

    describe("matchAllWords", function () {
        const ROOMS = [
            { name: "IT Support (Internal)", alias: "#IT-Support:example.org" },
            { name: "Unicorn Cafe", alias: "#unicorns:example.org" },
        ];
        const qm = new QueryMatcher(ROOMS, { keys: ["name", "alias"], matchAllWords: true });

        it.each([
            ["IT Support (Internal)", true],
            ["support int", true],
            // whitespace is stripped, so a query without spaces still matches across words
            ["ITSupport", true],
            ["IT Internal", false],
            ["internal it", false],
            ["  IT   -  Internal  ", false],
            ["example.org support", false],
        ])("matches %j, containing the whole query: %s", function (query, matchedWholeQuery) {
            expect(qm.matchWithDetails(query)).toEqual([{ object: ROOMS[0], matchedWholeQuery }]);
        });

        it.each(["IT External", "helpdesk", "   "])("does not match %j", function (query) {
            expect(qm.matchWithDetails(query)).toEqual([]);
        });

        it("ignores homoglyphs and diacritics", function () {
            expect(qm.match("Café Ünicorn")).toEqual([ROOMS[1]]);
        });

        it("lists objects containing the whole query before those containing only its words", function () {
            const objects = [{ name: "Updates for the Team" }, { name: "Team Updates" }, { name: "Random" }];
            const matcher = new QueryMatcher(objects, { keys: ["name"], matchAllWords: true });

            expect(matcher.match("team updates").map((it) => it.name)).toEqual([
                "Team Updates",
                "Updates for the Team",
            ]);
        });

        it("reports the best match of an object across its keys", function () {
            const objects = [{ name: "Updates for the Team", nick: "Team Updates" }];
            const matcher = new QueryMatcher(objects, { keys: ["name", "nick"], matchAllWords: true });

            expect(matcher.matchWithDetails("team updates")).toEqual([{ object: objects[0], matchedWholeQuery: true }]);
        });

        it("is off by default", function () {
            expect(new QueryMatcher(ROOMS, { keys: ["name"] }).match("IT Internal")).toEqual([]);
        });
    });
});
