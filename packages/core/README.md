# @open-apiary/core

The runtime. `invoke` calls one endpoint. It does no HTTP and holds no
state, so a route that imports one endpoint loads nothing of the others. The
public [`open-apiary`](../open-apiary) package re-exports it.

## Install

```sh
pnpm add open-apiary zod
```

## Usage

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
