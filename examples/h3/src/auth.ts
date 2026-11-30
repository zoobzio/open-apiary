import type { H3Event } from "h3";
import type { Caller } from "open-apiary";

import { getHeader } from "h3";

/**
 * The tokens of the example, and the caller of each. A real server checks a
 * signed token and reads the scopes from it. open-apiary takes no part in
 * that: it asks for the caller of a request and checks the scopes of the
 * endpoint against it.
 */
const TOKENS: { readonly [token: string]: Caller } = {
  "reader-token": { scopes: ["users:read"], subject: "reader" },
  "writer-token": {
    scopes: ["users:read", "users:write"],
    subject: "writer",
  },
  "auditor-token": { scopes: ["audit:read"], subject: "auditor" },
};

/** The caller of a request with no token, or with one that is not known. */
const ANONYMOUS: Caller = { scopes: [] };

/**
 * Builds the caller of a request from its bearer token. The router calls it
 * once for each request to an endpoint.
 */
export const callerOf = (event: H3Event): Caller => {
  const header = getHeader(event, "authorization") ?? "";
  const token = /^Bearer (.+)$/i.exec(header)?.[1];
  return (token !== undefined && TOKENS[token]) || ANONYMOUS;
};
