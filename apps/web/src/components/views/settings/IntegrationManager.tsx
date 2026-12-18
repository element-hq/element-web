/*
Copyright 2024 New Vector Ltd.
Copyright 2015-2021 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React from "react";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../../languageHandler";
import dis from "../../../dispatcher/dispatcher";
import { type ActionPayload } from "../../../dispatcher/payloads";
import Spinner from "../elements/Spinner";
import { getKeyBindingsManager } from "../../../KeyBindingsManager";
import { KeyBindingAction } from "../../../accessibility/KeyboardShortcuts";
import Heading from "../typography/Heading";
import * as ScalarMessaging from "../../../ScalarMessaging";

interface IProps {
    // false to display an error saying that we couldn't connect to the integration manager
    connected?: boolean;

    // true to display a loading spinner
    loading?: boolean;

    // The source URL to load
    url?: string;

    // The room the integration manager is opened for, the only room it may make requests about
    roomId?: string;

    // callback when the manager is dismissed
    onFinished: () => void;
}

interface IState {
    errored: boolean;
}

export default class IntegrationManager extends React.Component<IProps, IState> {
    private dispatcherRef?: string;
    // The window of the integration manager's iframe, while its requests are being handled
    private managerWindow?: Window;

    public static defaultProps: Partial<IProps> = {
        connected: true,
        loading: false,
    };

    public state = {
        errored: false,
    };

    public componentDidMount(): void {
        this.dispatcherRef = dis.register(this.onAction);
        document.addEventListener("keydown", this.onKeyDown);
    }

    public componentWillUnmount(): void {
        dis.unregister(this.dispatcherRef);
        document.removeEventListener("keydown", this.onKeyDown);
    }

    private onKeyDown = (ev: KeyboardEvent): void => {
        const action = getKeyBindingsManager().getAccessibilityAction(ev);
        switch (action) {
            case KeyBindingAction.Escape:
                ev.stopPropagation();
                ev.preventDefault();
                this.props.onFinished();
                break;
        }
    };

    private onAction = (payload: ActionPayload): void => {
        if (payload.action === "close_scalar") {
            this.props.onFinished();
        }
    };

    /**
     * Handles changes to the integration manager's iframe ref, ensuring that `ScalarMessaging` listens
     * to the correct window and origin.
     */
    private onIframeRef = (iframe: HTMLIFrameElement | null): void => {
        if (this.managerWindow) {
            ScalarMessaging.stopListening(this.managerWindow);
            this.managerWindow = undefined;
        }

        const managerWindow = iframe?.contentWindow;
        if (!managerWindow || !this.props.url || !this.props.roomId) return;
        let origin: string;
        try {
            origin = new URL(this.props.url).origin;
        } catch (e) {
            // Not a URL the iframe could have loaded
            logger.warn("Not handling requests from the integration manager as its URL is invalid", e);
            return;
        }
        ScalarMessaging.startListening({ window: managerWindow, origin, roomId: this.props.roomId });
        this.managerWindow = managerWindow;
    };

    private onError = (): void => {
        this.setState({ errored: true });
    };

    public render(): React.ReactNode {
        if (this.props.loading) {
            return (
                <div className="mx_IntegrationManager_loading">
                    <Heading size="3">{_t("integration_manager|connecting")}</Heading>
                    <Spinner />
                </div>
            );
        }

        if (!this.props.connected || this.state.errored) {
            return (
                <div className="mx_IntegrationManager_error">
                    <Heading size="3">{_t("integration_manager|error_connecting_heading")}</Heading>
                    <p>{_t("integration_manager|error_connecting")}</p>
                </div>
            );
        }

        return (
            // oxlint-disable-next-line react/iframe-missing-sandbox
            <iframe
                ref={this.onIframeRef}
                title={_t("common|integration_manager")}
                src={this.props.url}
                onError={this.onError}
            />
        );
    }
}
