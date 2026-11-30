# @open-apiary/core

The runtime. `makeApiary` makes the service of an API over the bundle that
`apiary build` wrote. `invoke` calls one endpoint, and the service runs it
for each call. Neither does HTTP. The public [`open-apiary`](../open-apiary)
package re-exports both.

## Install

```sh
pnpm add open-apiary zod
```

## The service

```ts
import bundle from "@acme/api";
import document from "@acme/api/openapi.json" with { type: "json" };
import { makeApiary } from "open-apiary";

const apiary = makeApiary(bundle, { document });
```

| Member                     | Description                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| `endpoints`                | The data of each endpoint: id, method, route, status, scopes, tags. A read loads no endpoint. |
| `endpoint(id)`             | The data of one endpoint.                                                                     |
| `load(id)`                 | Loads one endpoint. The first call imports its route module. A failed load runs again.        |
| `invoke(id, raw, caller)`  | Loads the endpoint and runs `invoke` on it. The body is typed from the bundle.                |
| `respond(id, raw, caller)` | As `invoke`, but an `ApiaryError` becomes `{ status, body }` instead of a throw.              |
| `document`                 | The OpenAPI document of the options, for the integration to serve.                            |

The options are `authorize`, the authorization function of every call, and
`document`. An id that the bundle lacks is an `UnknownEndpointError`. A
route module whose default export is not an endpoint is an
`InvalidRouteModuleError`.

A framework integration is a wrapper around the service. It registers one
route for each entry of `endpoints`, turns a request into a raw input and a
caller, calls `respond`, and sends the status and the body.

## One endpoint

```ts
import getUser from "@acme/api/routes/getUsersById";
import { invoke, ApiaryError } from "open-apiary";

try {
  const { status, body } = await invoke(
    getUser,
    { path: { id: "42" }, query: {}, headers: {} },
    { scopes: ["users:read"] },
    {
      authorize: (caller, scopes) =>
        scopes.every((s) => caller.scopes.includes(s)),
    },
  );
} catch (error) {
  if (error instanceof ApiaryError) {
    // error.status, error.body
  }
}
```

`invoke` runs these steps:

1. It checks the scopes of the endpoint against the caller with `authorize`.
   A failure is `ForbiddenError`, status 403. The default requires every
   scope of the endpoint in the scopes of the caller.
2. It parses `path`, `query`, `headers`, and `body` with the validators of
   the endpoint. A missing `path`, `query`, or `headers` is an empty object.
   A failure is `InvalidInputError`, status 400, with the issues of every
   part.
3. It runs the handler with a context: `caller` and `endpoint`.
4. It parses the value with the output validator. A failure is
   `InvalidOutputError`, status 500.

The result is `{ status, body }`. The body is typed from the output
validator of the endpoint. An `ApiaryError` from the handler propagates as
it is, and so does any other error.

The core knows nothing of what a handler uses. A handler imports its
database, its clients, and its other code as any module does.
