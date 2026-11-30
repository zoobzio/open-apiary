import type { H3Event } from "h3";
import type { Caller } from "open-apiary";
// The types of the API declare what a caller has beside the scopes, so the
// callers below are checked against it.
import type {} from "@open-apiary/example-api/types";

import { getHeader } from "h3";

/**
 * The tokens of the example, and the caller of each. A real server checks a
 * signed token and reads the scopes from it. open-apiary takes no part in
 * that: it asks for the caller of a request, answers with a 401 when an
 * endpoint requires one and the request has none, and checks the scopes of
 * the endpoint against it.
 */
const TOKENS: { readonly [token: string]: Caller } = {
  "reader-token": { scopes: ["users:read"], subject: "reader" },
  "writer-token": {
    scopes: ["users:read", "users:write"],
    subject: "writer",
  },
  "auditor-token": { scopes: ["audit:read"], subject: "auditor" },
};

/**
 * Builds the caller of a request from its bearer token. The router calls it
 * once for each request to an endpoint. A request with no token, or with
 * one that is not known, has no caller: an endpoint that requires one
 * answers it with a 401.
 */
export const callerOf = (event: H3Event): Caller | undefined => {
  const header = getHeader(event, "authorization") ?? "";
  const token = /^Bearer (.+)$/i.exec(header)?.[1];
  return token === undefined ? undefined : TOKENS[token];
};
