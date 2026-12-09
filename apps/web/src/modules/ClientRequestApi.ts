/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { ClientRequestApi as IClientRequestApi } from "@element-hq/element-web-module-api";
import type { IHttpOpts, MatrixHttpApi } from "matrix-js-sdk/src/matrix";

/**
 * Makes requests authenticated with the user's access token, refusing any to an origin the module hasn't permitted.
 */
export class ClientRequestApi implements IClientRequestApi {
    /**
     * @param getClient - Returns the current client, whose access token is sent. Called for each request so that
     * modules holding on to this API keep working across logout and login.
     * @param permittedOrigins - Origins that requests may be made to.
     */
    public constructor(
        private readonly getClient: () => { http: Pick<MatrixHttpApi<IHttpOpts>, "authedFetch"> },
        private readonly permittedOrigins: Set<string>,
    ) {}

    public async doAuthenticatedRequest(resource: URL | string, init?: RequestInit): Promise<Response> {
        if (typeof resource === "string") {
            resource = new URL(resource);
        }
        if (!this.permittedOrigins.has(resource.origin)) {
            throw new Error(`Requests are not permitted to ${resource.origin}`);
        }
        return this.getClient().http.authedFetch(resource, init);
    }
}
