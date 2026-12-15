/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

// Installs IDBKeyRange and the other IndexedDB globals the log store uses
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { logger } from "matrix-js-sdk/src/logger";

import { cleanup, ConsoleLogger, flush, getLogsForReport, IndexedDBLogStore, init, tryInitStorage } from "./rageshake";
import { consoleFunctionsToLevels, type LogFunctionName } from "./logFormat";
import { listenForWorkerLogs, type WorkerLogLine } from "./workerLogs";

// init() listens on a BroadcastChannel it never closes, which would keep the test run alive
vi.mock("./workerLogs", () => ({ listenForWorkerLogs: vi.fn() }));

describe("setup", () => {
    const consoleFunctions = Object.keys(consoleFunctionsToLevels) as LogFunctionName[];
    let originalConsole: Pick<Console, LogFunctionName>;

    function resetRageshake(): void {
        delete window.mx_rage_logger;
        delete window.mx_rage_initPromise;
        delete window.mx_rage_initStoragePromise;
        delete window.mx_rage_store;
    }

    function setIndexedDB(indexedDB: IDBFactory | undefined): void {
        Object.defineProperty(window, "indexedDB", { value: indexedDB, configurable: true });
    }

    beforeEach(() => {
        // init() patches the console, so put it back afterwards
        originalConsole = Object.fromEntries(consoleFunctions.map((fn) => [fn, window.console[fn]])) as Pick<
            Console,
            LogFunctionName
        >;
        resetRageshake();
        setIndexedDB(new IDBFactory());
        vi.spyOn(logger, "log").mockReturnValue(undefined);
    });

    afterEach(() => {
        Object.assign(window.console, originalConsole);
        resetRageshake();
        vi.restoreAllMocks();
    });

    describe("init", () => {
        it("sets up the logger once", async () => {
            const first = init(false);
            await first;

            expect(window.mx_rage_logger).toBeInstanceOf(ConsoleLogger);
            expect(init(false)).toBe(first);
        });

        it("stores what is logged to the console", async () => {
            await init(false);

            window.console.info("hello rageshake");

            expect(window.mx_rage_logger!.flush()).toContain("hello rageshake");
        });

        it("stores lines logged by workers", async () => {
            await init(false);
            const onLine = vi.mocked(listenForWorkerLogs).mock.lastCall![0];

            onLine({ source: "test-worker", level: "W", line: "from the worker" } satisfies WorkerLogLine);

            expect(window.mx_rage_logger!.flush()).toContain("[test-worker] from the worker");
        });

        it("stores unhandled promise rejections", async () => {
            await init(false);

            window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: "it broke" }));

            expect(window.mx_rage_logger!.flush()).toContain("Unhandled promise rejection: it broke");
        });

        it("sets up persistence if asked to", async () => {
            await init();

            expect(window.mx_rage_store).toBeInstanceOf(IndexedDBLogStore);
        });
    });

    describe("tryInitStorage", () => {
        beforeEach(async () => {
            await init(false);
        });

        it("connects to a log store in IndexedDB once", async () => {
            const consume = vi.spyOn(IndexedDBLogStore.prototype, "consume");

            const first = tryInitStorage();
            await first;

            expect(window.mx_rage_store).toBeInstanceOf(IndexedDBLogStore);
            expect(tryInitStorage()).toBe(first);
            // Old logs are cleaned up in the background
            await vi.waitFor(() => expect(consume).toHaveBeenCalled());
        });

        it("logs a failure to clean up old logs", async () => {
            const error = vi.spyOn(logger, "error").mockReturnValue(undefined);
            vi.spyOn(IndexedDBLogStore.prototype, "consume").mockRejectedValue(new Error("no space"));

            await tryInitStorage();

            await vi.waitFor(() =>
                expect(error).toHaveBeenCalledWith("Error cleaning up rageshake store", expect.any(Error)),
            );
        });

        it("keeps logs in memory if IndexedDB is unavailable", async () => {
            setIndexedDB(undefined);

            await tryInitStorage();

            expect(window.mx_rage_store).toBeUndefined();
        });
    });

    describe("with a log store", () => {
        beforeEach(async () => {
            await init();
        });

        it("flushes the store", () => {
            const storeFlush = vi.spyOn(window.mx_rage_store!, "flush");
            flush();
            expect(storeFlush).toHaveBeenCalled();
        });

        it("cleans up the store", async () => {
            const consume = vi.spyOn(window.mx_rage_store!, "consume");
            await cleanup();
            expect(consume).toHaveBeenCalled();
        });

        it("reports the logs from the store", async () => {
            window.console.info("stored line");

            const logs = await getLogsForReport();

            expect(logs.map((log) => log.lines).join("")).toContain("stored line");
        });
    });

    it("refuses to report logs before it has been set up", async () => {
        await expect(getLogsForReport()).rejects.toThrow("No console logger, did you forget to call init()?");
    });

    describe("without a log store", () => {
        beforeEach(async () => {
            await init(false);
        });

        it("does nothing when flushing or cleaning up", async () => {
            expect(() => flush()).not.toThrow();
            await expect(cleanup()).resolves.toBeUndefined();
        });

        it("reports the logs held in memory", async () => {
            window.console.info("memory line");

            const logs = await getLogsForReport();

            expect(logs).toEqual([{ lines: expect.stringContaining("memory line"), id: "-" }]);
        });
    });
});
