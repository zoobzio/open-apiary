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

| Member                      | Description                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `endpoints`                 | The data of each endpoint: id, method, route, status, scopes, tags. A read loads no endpoint. |
| `endpoint(id)`              | The data of one endpoint.                                                                     |
| `load(id)`                  | Loads one endpoint. The first call imports its route module. A failed load runs again.        |
| `invoke(id, raw, caller)`   | Loads the endpoint and runs `invoke` on it. The body is typed from the bundle.                |
| `respond(id, raw, caller)`  | As `invoke`, but an `ApiaryError` becomes `{ status, body }` instead of a throw.              |
| `document`                  | The OpenAPI document of the options, for the integration to serve.                            |
| `register(contract, Class)` | Registers a service class under a contract, for the handlers to resolve. Returns the service. |
| `dispose()`                 | Disposes the singletons that the calls built. A server calls it when it shuts down.           |

The options are `authorize`, the authorization function of every call,
`document`, and `container`, which replaces the container that the service
makes. An id that the bundle lacks is an `UnknownEndpointError`. A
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
3. It opens a scope of the container and runs the handler with a context:
   `caller`, `endpoint`, and `resolve`.
4. It disposes the scope, and with it each scoped service that the handler
   resolved, whether the handler returned or threw.
5. It parses the value with the output validator. A failure is
   `InvalidOutputError`, status 500.

The result is `{ status, body }`. The body is typed from the output
validator of the endpoint. An `ApiaryError` from the handler propagates as
it is, and so does any other error.

## Services

A handler imports the code that every server runs the same way. What
differs by server, such as a database, is a service: the API names it with
a contract, the server registers a class under the contract, and the handler
resolves it.

```ts
// The API.
export interface Users {
  find(id: string): User | undefined;
}
export const Users = apiary.contract<Users>("users");

export default apiary
  .GET("/users/{id}", { path: Id }, User)
  .handle((ctx, input) => ctx.resolve(Users).find(input.path.id));

// The server.
const service = makeApiary(bundle).register(Users, MemoryUsers);
```

`register` rejects a class that does not satisfy the interface of the
contract, at compile time. `ctx.resolve` throws `UnregisteredServiceError`
for a contract with no class. The error is not an `ApiaryError`, so it
reaches the framework, which answers 500.

An API can ship the class of a contract itself. The bundle then holds it,
with the classes of the presets of the API, and `makeApiary` provides each
one to the container. The server registers a class only for a contract that
the bundle leaves open, or to replace one:

```ts
// The API, in the file that the `services` of its config names.
export default apiary.services().provide(Clock, SystemClock);
```

A class is a singleton unless it has `static readonly scoped = true`. A
singleton is built at the first resolve and kept until `dispose()`. A scoped
service is built once for each call that resolves it, takes the context of
the call in its constructor, and is disposed when the handler ends. A
service that holds a resource has a `dispose` method. The lifetimes, the
errors, and the container itself are in
[`@open-apiary/container`](../container).

`invoke` on one endpoint takes the container as an option:
`invoke(endpoint, raw, caller, { container })`. Without one, no contract
resolves.
