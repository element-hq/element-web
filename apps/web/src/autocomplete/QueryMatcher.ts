/*
Copyright 2024 New Vector Ltd.
Copyright 2018 Michael Telatynski <7t3chguy@gmail.com>
Copyright 2018 New Vector Ltd
Copyright 2017 Aviral Dasgupta

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { at, uniq, uniqBy } from "lodash";
import { removeHiddenChars } from "matrix-js-sdk/src/utils";

import { type TimelineRenderingType } from "../contexts/RoomContext";
import { type Leaves } from "../@types/common";

interface IOptions<T extends object> {
    keys: Array<Leaves<T>>;
    funcs?: Array<(o: T) => string | string[]>;
    shouldMatchWordsOnly?: boolean;
    // whether to also match objects containing every word of the query, in any order, rather than only the whole
    // query. Such matches come after those containing the whole query. Defaults to false
    matchAllWords?: boolean;
    // whether to apply unhomoglyph and strip diacritics to fuzz up the search. Defaults to true
    fuzzy?: boolean;
    context?: TimelineRenderingType;
}

/**
 * An object matched by {@link QueryMatcher.matchWithDetails}.
 */
export interface QueryMatcherResult<T> {
    object: T;
    /** True if the object contains the whole query, false if it only contains each of its words. */
    matchedWholeQuery: boolean;
}

/**
 * Simple search matcher that matches any results with the query string anywhere
 * in the search string. Returns matches in the order the query string appears
 * in the search key, earliest first, then in the order the search key appears
 * in the provided array of keys, then in the order the items appeared in the
 * source array. With `matchAllWords`, objects containing every word of the
 * query but not the whole query come after all of those.
 *
 * @param {Object[]} objects Initial list of objects. Equivalent to calling
 *     setObjects() after construction
 * @param {Object} options Options object
 * @param {string[]} options.keys List of keys to use as indexes on the objects
 * @param {function[]} options.funcs List of functions that when called with the
 *     object as an arg will return a string to use as an index
 */
export default class QueryMatcher<T extends object> {
    private _options: IOptions<T>;
    // Keyed by the processed key value. `searchKey` is the text the query is matched against, prepared once here
    // rather than on every call to match().
    private _items = new Map<string, { searchKey: string; candidates: { object: T; keyWeight: number }[] }>();

    public constructor(objects: T[], options: IOptions<T> = { keys: [] }) {
        this._options = options;

        // By default, we remove any characters which are not letters, numbers or underscores from the
        // query and the value being queried before matching. This must be set before setObjects() prepares the keys.
        if (this._options.shouldMatchWordsOnly === undefined) {
            this._options.shouldMatchWordsOnly = true;
        }

        this.setObjects(objects);
    }

    public setObjects(objects: T[]): void {
        this._items = new Map();

        for (const object of objects) {
            // Need to use unsafe coerce here because the objects can have any
            // type for their values. We assume that those values who's keys have
            // been specified will be string. Also, we cannot infer all the
            // types of the keys of the objects at compile.
            const keyValues = at<string>(<any>object, this._options.keys);

            if (this._options.funcs) {
                for (const f of this._options.funcs) {
                    const v = f(object);
                    if (Array.isArray(v)) {
                        keyValues.push(...v);
                    } else {
                        keyValues.push(v);
                    }
                }
            }

            for (const [index, keyValue] of Object.entries(keyValues)) {
                if (!keyValue) continue; // skip falsy keyValues
                const key = this.processQuery(keyValue);
                if (!this._items.has(key)) {
                    this._items.set(key, { searchKey: this.stripNonWordChars(key), candidates: [] });
                }
                this._items.get(key)!.candidates.push({
                    keyWeight: Number(index),
                    object,
                });
            }
        }
    }

    public match(query: string, limit = -1): T[] {
        return this.matchWithDetails(query, limit).map((result) => result.object);
    }

    /**
     * Like {@link match}, but also says how well each object matched.
     */
    public matchWithDetails(query: string, limit = -1): QueryMatcherResult<T>[] {
        // Split into words before processing, as processing strips whitespace.
        const words = this._options.matchAllWords
            ? uniq(query.split(/\s+/).map((word) => this.stripNonWordChars(this.processQuery(word)))).filter(Boolean)
            : [];
        query = this.stripNonWordChars(this.processQuery(query));
        if (query.length === 0) {
            return [];
        }
        const matches: {
            index: number;
            object: T;
            keyWeight: number;
            matchedWholeQuery: boolean;
        }[] = [];
        // Iterate through the map & check each key.
        // ES6 Map iteration order is defined to be insertion order, so results
        // here will come out in the order they were put in.
        for (const { searchKey, candidates } of this._items.values()) {
            let index = searchKey.indexOf(query);
            const matchedWholeQuery = index !== -1;
            if (!matchedWholeQuery) {
                // A single word is the whole query, which has already failed to match.
                if (words.length < 2 || !words.every((word) => searchKey.includes(word))) continue;
                index = Math.min(...words.map((word) => searchKey.indexOf(word)));
            }
            matches.push(...candidates.map((candidate) => ({ index, matchedWholeQuery, ...candidate })));
        }

        // Sort matches containing the whole query first, then by where the query
        // appeared in the search key, then by where the matched key appeared in
        // the provided array of keys.
        matches.sort((a, b) => {
            if (a.matchedWholeQuery !== b.matchedWholeQuery) {
                return a.matchedWholeQuery ? -1 : 1;
            }
            if (a.index < b.index) {
                return -1;
            } else if (a.index === b.index) {
                if (a.keyWeight < b.keyWeight) {
                    return -1;
                } else if (a.keyWeight === b.keyWeight) {
                    return 0;
                }
            }

            return 1;
        });

        // Now remove any duplicates, keeping each object's best match.
        const dedupped = uniqBy(matches, (match) => match.object).map(({ object, matchedWholeQuery }) => ({
            object,
            matchedWholeQuery,
        }));
        const maxLength = limit === -1 ? dedupped.length : limit;

        return dedupped.slice(0, maxLength);
    }

    /**
     * Removes everything but letters, numbers and underscores when matching words only. Letters and numbers from
     * every script are kept, so that names in non-Latin scripts can still be matched.
     */
    private stripNonWordChars(text: string): string {
        if (!this._options.shouldMatchWordsOnly) return text;
        return text.replace(/[^\p{L}\p{M}\p{N}_]/gu, "");
    }

    private processQuery(query: string): string {
        if (this._options.fuzzy !== false) {
            // lower case both the input and the output for consistency
            return removeHiddenChars(query.toLowerCase()).toLowerCase();
        }
        return query.toLowerCase();
    }
}
