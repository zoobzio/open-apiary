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
| `check()`                   | Throws `UnfilledContractsError` when a contract of the bundle has no class.                   |
| `register(contract, Class)` | Puts a class under a contract, in place of the one of the bundle. For a test.                 |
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

A handler imports the code that it runs the same way everywhere. What it
gets by name is a service: a contract names it, a class fills the contract,
and the handler resolves it.

```ts
// src/contracts/users.ts
export const UsersContract = apiary.contract<Users>("users");

// src/services/users.ts
export default class MemoryUsers implements Users {
  static readonly contract = UsersContract;

  find(id: string) { … }
}

// src/endpoints/users/get.ts
export default apiary
  .GET("/users/{id}", { path: Id }, User)
  .handle((ctx, input) => ctx.resolve(UsersContract).find(input.path.id));
```

The build writes the classes of the API and of its presets to the bundle,
in the order of the layers, and `makeApiary` provides each one to the
container. A later class takes the contract of an earlier one. A server
registers nothing:

```ts
const service = makeApiary(bundle);
```

The bundle also lists the key of each contract. `check()` throws
`UnfilledContractsError`, with every key that no class fills. An
integration calls it when it mounts the service, and each `invoke` and
`respond` runs it until it passes, so an open contract is an error at
startup and not at the first resolve of it.

`register` puts a class under a contract in place of the one of the
bundle. It is for a test, which sets a fake where the service was:

```ts
const service = makeApiary(bundle).register(UsersContract, FakeUsers);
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
