/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi } from "vitest";
import { ClientEvent, type MatrixClient, type ReceivedToDeviceMessage } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { createTestClient, stubClient } from "test-utils";
import type { EventContentTransformCallback } from "@element-hq/element-web-module-api";

import { ClientApi } from "./ClientApi";
import { ClientRequestApi } from "./ClientRequestApi";
import { Room } from "./models/Room";
import { MatrixDispatcher } from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import { MatrixClientPeg } from "../MatrixClientPeg";

function emitMessage(client: MatrixClient): void {
    client.emit(ClientEvent.ReceivedToDeviceMessage, {
        message: { type: "org.example.message", sender: "@sender:example.org", content: {} },
        encryptionInfo: null,
    } as ReceivedToDeviceMessage);
}

describe("ClientApi", () => {
    it("does not inspect the device identity before to-device communication is used", () => {
        const getUserId = vi.fn().mockReturnValue("@alice:example.org");
        const partialClient = { getUserId } as unknown as MatrixClient;
        const dispatcher = new MatrixDispatcher();

        expect(() => {
            new ClientApi(dispatcher);
            dispatcher.dispatch({ action: Action.OnLoggedIn, client: partialClient }, true);
        }).not.toThrow();
        expect(getUserId).not.toHaveBeenCalled();
    });

    it("should return module room from getRoom()", () => {
        stubClient();
        const client = new ClientApi(new MatrixDispatcher());
        const moduleRoom = client.getRoom("!foo:matrix.org");
        expect(moduleRoom).toBeInstanceOf(Room);
        expect(moduleRoom?.id).toStrictEqual("!foo:matrix.org");
    });

    it("keeps a receive-only subscription across login and logout", () => {
        const firstClient = stubClient();
        const dispatcher = new MatrixDispatcher();
        const client = new ClientApi(dispatcher);
        const listener = vi.fn();
        const unsubscribe = client.toDevice.onMessage("org.example.message", listener);

        dispatcher.dispatch({ action: Action.OnLoggedIn, client: firstClient }, true);
        emitMessage(firstClient);
        expect(listener).toHaveBeenCalledOnce();

        dispatcher.dispatch({ action: Action.OnLoggedOut }, true);
        emitMessage(firstClient);
        expect(listener).toHaveBeenCalledOnce();

        const secondClient = createTestClient();
        dispatcher.dispatch({ action: Action.OnLoggedIn, client: secondClient }, true);
        emitMessage(secondClient);
        expect(listener).toHaveBeenCalledTimes(2);

        unsubscribe();
        emitMessage(secondClient);
        expect(listener).toHaveBeenCalledTimes(2);
    });

    describe.each(["registerEventContentTransform", "registerEncryptedEventContentTransform"] as const)(
        "%s",
        (method) => {
            /** A client which records the transforms currently registered with it. */
            function clientWithTransforms(): { client: MatrixClient; transforms: EventContentTransformCallback[] } {
                const transforms: EventContentTransformCallback[] = [];
                const client = createTestClient();
                client[method] = (transform) => {
                    transforms.push(transform);
                    return () => void transforms.splice(transforms.indexOf(transform), 1);
                };
                return { client, transforms };
            }

            const event = { roomId: "!room:example.org", type: "m.room.message", content: {} };

            /** The names of the given transforms, which must have been made by {@link named}, in order. */
            const namesOf = (transforms: EventContentTransformCallback[]): unknown[] =>
                transforms.map((transform) => transform(event).name);
            const named =
                (name: string): EventContentTransformCallback =>
                ({ content }) => ({ ...content, name });
            const first = named("first");
            const second = named("second");

            it("registers with the current client", () => {
                const { client, transforms } = clientWithTransforms();
                const dispatcher = new MatrixDispatcher();
                const api = new ClientApi(dispatcher);
                dispatcher.dispatch({ action: Action.OnLoggedIn, client }, true);

                const unregister = api[method](first);
                expect(namesOf(transforms)).toEqual(["first"]);
                unregister();
                expect(transforms).toEqual([]);
            });

            it("keeps transforms, in order, across login and logout", () => {
                const session1 = clientWithTransforms();
                const session2 = clientWithTransforms();
                const dispatcher = new MatrixDispatcher();
                const api = new ClientApi(dispatcher);

                // Registered before there is a client at all
                const unregisterFirst = api[method](first);
                api[method](second);

                dispatcher.dispatch({ action: Action.OnLoggedIn, client: session1.client }, true);
                expect(namesOf(session1.transforms)).toEqual(["first", "second"]);

                // The old client may still be sending an event, so it keeps the transforms
                dispatcher.dispatch({ action: Action.OnLoggedOut }, true);
                expect(namesOf(session1.transforms)).toEqual(["first", "second"]);

                // Unregistering while logged out means the next client doesn't get it
                unregisterFirst();
                expect(namesOf(session1.transforms)).toEqual(["second"]);
                dispatcher.dispatch({ action: Action.OnLoggedIn, client: session2.client }, true);
                expect(namesOf(session2.transforms)).toEqual(["second"]);
            });

            it("gives each transform its own copy of the content", () => {
                const { client, transforms } = clientWithTransforms();
                const dispatcher = new MatrixDispatcher();
                const api = new ClientApi(dispatcher);
                dispatcher.dispatch({ action: Action.OnLoggedIn, client }, true);

                const transform = vi.fn(({ content }) => {
                    content.label = "secret";
                    content["m.new_content"].label = "secret";
                    return content;
                });
                api[method](transform);

                const content = { "body": "* hi", "m.new_content": { body: "hi" } };
                const result = transforms[0]({ ...event, content });

                expect(transform).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({ roomId: event.roomId, type: event.type }),
                );
                expect(result).toEqual({
                    "body": "* hi",
                    "label": "secret",
                    "m.new_content": { body: "hi", label: "secret" },
                });
                // The caller's object is unchanged, including nested objects.
                expect(content).toEqual({ "body": "* hi", "m.new_content": { body: "hi" } });
            });

            it("logs and rethrows an error from a transform", () => {
                const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
                const { client, transforms } = clientWithTransforms();
                const dispatcher = new MatrixDispatcher();
                const api = new ClientApi(dispatcher);
                dispatcher.dispatch({ action: Action.OnLoggedIn, client }, true);

                const error = new Error("transform failed");
                api[method](() => {
                    throw error;
                });

                expect(() => transforms[0](event)).toThrow(error);
                expect(errorSpy).toHaveBeenCalledWith(
                    expect.stringContaining("module's event content transform"),
                    error,
                );
            });
        },
    );

    describe("getClientRequestApi", () => {
        /** Make a stubbed client the current one, returning its mocked `authedFetch`. */
        function stubClientWithFetch(): ReturnType<typeof vi.fn> {
            const client = stubClient();
            const authedFetch = vi.fn().mockResolvedValue(new Response());
            client.http = { authedFetch } as unknown as MatrixClient["http"];
            return authedFetch;
        }

        it("should return a request API", () => {
            stubClientWithFetch();
            const requestApi = new ClientApi(new MatrixDispatcher()).getClientRequestApi(new Set());
            expect(requestApi).toBeInstanceOf(ClientRequestApi);
        });

        it("should use the current client for each request, across logout and login", async () => {
            const firstFetch = stubClientWithFetch();
            const requestApi = new ClientApi(new MatrixDispatcher()).getClientRequestApi(
                new Set(["https://matrix.example.org"]),
            );
            await requestApi.doAuthenticatedRequest("https://matrix.example.org/foo");
            expect(firstFetch).toHaveBeenCalledOnce();

            // Logged out: no client to make the request with.
            vi.spyOn(MatrixClientPeg, "safeGet").mockImplementation(() => {
                throw new Error("not logged in");
            });
            await expect(requestApi.doAuthenticatedRequest("https://matrix.example.org/foo")).rejects.toThrow(
                "not logged in",
            );

            // Logged in again: the same request API uses the new client.
            const secondFetch = stubClientWithFetch();
            await requestApi.doAuthenticatedRequest("https://matrix.example.org/foo");
            expect(secondFetch).toHaveBeenCalledOnce();
            expect(firstFetch).toHaveBeenCalledOnce();
        });
    });

    describe("waitForClientStarted", () => {
        it("should resolve once the client has started", async () => {
            const dispatcher = new MatrixDispatcher();
            const client = new ClientApi(dispatcher);
            const onStarted = vi.fn();
            void client.waitForClientStarted().then(onStarted);

            await Promise.resolve();
            expect(onStarted).not.toHaveBeenCalled();

            dispatcher.dispatch({ action: Action.ClientStarted }, true);
            await vi.waitFor(() => expect(onStarted).toHaveBeenCalled());
        });

        it("should resolve immediately if the client has already started", async () => {
            const dispatcher = new MatrixDispatcher();
            const client = new ClientApi(dispatcher);
            dispatcher.dispatch({ action: Action.ClientStarted }, true);

            await expect(client.waitForClientStarted()).resolves.toBeUndefined();
        });

        it("should wait for the next start after logout", async () => {
            const dispatcher = new MatrixDispatcher();
            const client = new ClientApi(dispatcher);
            dispatcher.dispatch({ action: Action.ClientStarted }, true);
            dispatcher.dispatch({ action: Action.OnLoggedOut }, true);

            const onStarted = vi.fn();
            void client.waitForClientStarted().then(onStarted);
            await Promise.resolve();
            expect(onStarted).not.toHaveBeenCalled();

            dispatcher.dispatch({ action: Action.ClientStarted }, true);
            await vi.waitFor(() => expect(onStarted).toHaveBeenCalled());
        });
    });
});
