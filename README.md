# open-apiary

open-apiary is a toolkit for a headless API. You write endpoints as
TypeScript modules. A build kit turns them into a package: one module for
each route, a manifest of the routes, and an OpenAPI document. A framework
integration reads the manifest and hosts each route on its own, so a route
holds the code of its endpoint and nothing of the others.

open-apiary does three things: it manages the routes, it validates what an
endpoint takes and what it returns, and it writes the document. The code of
a handler is yours. It gets what it needs by import.

This repo contains the authoring library, the runtime, the build kit, an h3
integration, a Nuxt module, and an example API package.

## Anatomy

An API is a directory with a fixed layout. The build knows where each thing
is, so a config names no file:

```
apiary.config.ts      the presets, the security scheme, the OpenAPI info
src/
  endpoints/          the endpoints, as the default or the named exports of a file
  providers/          one provider class in each file, as its default export
  contracts/          the contracts of the providers, as named exports
  exceptions/         the exception classes of the API, as named exports
  types/              the interfaces of the contracts
```

An endpoint is the default export of a file under `endpoints/`, or a named
one, so a file can hold several that are alike. The route,
the validators, and the output validator are the arguments. The handler and
the metadata are method calls:

```ts
// src/endpoints/users/get.ts
import { apiary } from "open-apiary";
import { z } from "zod";

import { UsersContract } from "../../contracts/users";
import { User } from "../../schemas";

export default apiary
  .GET("/users/{id}", { path: z.object({ id: z.uuid() }) }, User)
  .handle((ctx, input) => ctx.resolve(UsersContract).find(input.path.id))
  .withScopes("users:read")
  .withTags("users")
  .withSpec({ summary: "Get a user" });
```

A provider is three files: the interface, the contract that names it, and
the class that fills the contract. The class is the default export of a file
under `providers/`, and its static `contract` says which contract it fills:

```ts
// src/types/users.ts
export interface Users {
  find(id: string): User | undefined;
}

// src/contracts/users.ts
export const UsersContract = apiary.contract<Users>("users");

// src/providers/users.ts
export default class MemoryUsers implements Users {
  static readonly contract = UsersContract;

  find(id: string) { … }
}
```

A class is a singleton. With `static readonly perLifetime = true`, each call
builds its own, from the context of the call.

The build fails for a file under `endpoints/` that exports no endpoint, and
for a file under `providers/` that exports no such class. It skips a name
that starts with `_`, and a `*.test.*` or `*.spec.*` file, so a helper or a
test sits beside the code. The route of an endpoint is in its code, and not
in the path of its file.

`apiary.config.ts` holds what is not a location. It is optional:

```ts
import { defineConfig } from "@open-apiary/kit";

export default defineConfig({
  security: "bearer",
  openapi: {
    info: { title: "Example API" },
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
    },
  },
});
```

```sh
apiary build
```

The build writes:

```
.dist/
  manifest.json      the data of each endpoint: id, method, route, status, scopes, tags
  routes/<id>.mjs    one module for each endpoint
  _chunks/*.mjs      the code that two or more routes share
  index.mjs          the bundle: the data of the manifest, and a lazy import of each route
  contracts.mjs      every contract of the API
  exceptions.mjs     every exception class of the API
  providers.mjs       the provider classes of the API
  types.d.mts        every type under types/
  openapi.json       the OpenAPI document
  openapi.d.ts       the types of the document, from openapi-typescript
```

Each module has a declaration beside it. The package exports them, and the
build fails, with the entries to set, when the `exports` of `package.json`
leave one out:

```json
{
  "exports": {
    ".": { "types": "./.dist/index.d.mts", "import": "./.dist/index.mjs" },
    "./routes/*": {
      "types": "./.dist/routes/*.d.mts",
      "import": "./.dist/routes/*.mjs"
    },
    "./contracts": {
      "types": "./.dist/contracts.d.mts",
      "import": "./.dist/contracts.mjs"
    },
    "./providers": {
      "types": "./.dist/providers.d.mts",
      "import": "./.dist/providers.mjs"
    },
    "./types": {
      "types": "./.dist/types.d.mts",
      "import": "./.dist/types.mjs"
    },
    "./manifest.json": "./.dist/manifest.json",
    "./openapi.json": "./.dist/openapi.json",
    "./openapi": { "types": "./.dist/openapi.d.ts" }
  }
}
```

The runtime is one engine. `makeApiary` makes it over the bundle. It lists
the endpoints, loads the module of each at its first call, and runs the
calls. It does no HTTP. A framework integration is a wrapper around it: the
integration turns a request into an input and a caller, and sends what the
engine answers:

```ts
import bundle from "@acme/api";
import document from "@acme/api/openapi.json" with { type: "json" };
import { makeApiary } from "open-apiary";

const apiary = makeApiary(bundle, { document });

const { status, body } = await apiary.respond(
  "getUsersById",
  { path: { id } },
  { scopes: ["users:read"] },
);
```

A framework with a build step reads the manifest. The Nuxt module makes the
engine, registers one lazy server handler for each entry, and Nitro splits
the server by endpoint:

```ts
export default defineNuxtConfig({
  modules: ["@open-apiary/nuxt"],
  openApiary: { package: "@acme/api", base: "/api" },
});
```

It serves each endpoint under `/api`, `/api/openapi.json`, and `/api/docs`
with Scalar.

A server with no build step makes the engine itself and hands it to the
h3 router. Each route loads its module at its first request:

```ts
import { createApiaryRouter } from "@open-apiary/h3";

app.use(createApiaryRouter(apiary, { base: "/api" }));
```

An API takes other APIs in as presets. A preset is a package that
`apiary build` wrote, with the same layout, and the config lists it by
name:

```ts
export default defineConfig({
  presets: ["@acme/auth-api"],
});
```

The presets are layers, in the order of the list, and the source of the API
is the layer over them. A later layer replaces an endpoint of an earlier
one on the same route, and a provider of an earlier one for the same
contract. A handler resolves a provider by its contract, whichever layer
holds the class:

```ts
import { MailerContract } from "@acme/auth-api/contracts";

ctx.resolve(MailerContract).send(message);
```

A preset can name a contract and ship no class for it, such as a database.
The API that takes the preset fills it with a file under its own
`providers/`. An app mounts one built package and registers no provider. It
fails at startup, with the key of each one, when a contract has no class in
any layer.

Under the engine is `invoke`. It takes one endpoint and holds no state. It
checks
the scopes of the caller, parses each part of the input, runs the handler,
and parses the output. The body is typed from the output validator:

```ts
import getUser from "@acme/api/routes/getUsersById";
import { invoke } from "open-apiary";

const { status, body } = await invoke(
  getUser,
  { path: { id } },
  { scopes: ["users:read"] },
);
```

## The caller

A caller is who a request is from: the server builds one from the request,
and a request with none has no caller. An endpoint requires one with
`withAuth`, or with `withScopes`, which asks for scopes too:

```ts
export default apiary
  .GET("/me", {}, Profile)
  .withAuth()
  .handle((ctx) => ctx.resolve(UsersContract).profile(ctx.caller.userId));
```

The core answers such an endpoint with a 401 for a request with no caller,
before the handler runs, and with a 403 for a caller without the scopes.
The document lists the scheme of the config under the `security` of the
operation, and the 401 under its `responses`. A handler that `handle` takes
after `withAuth` or `withScopes` has a `ctx.caller` that is always there.
In any other handler it may be `undefined`.

An API declares once what a caller has beside the scopes, and every handler
and provider reads it typed. A file under `src/types/` is the place, so the
built package carries the declaration to the server:

```ts
// src/types/caller.ts
declare module "open-apiary" {
  interface Caller {
    readonly userId: string;
  }
}

export {};
```

An API declares its scopes in the same file, and `withScopes` then takes
no other, so a scope with a typo fails to compile:

```ts
declare module "open-apiary" {
  interface Vocabulary {
    scope: "users:read" | "users:write";
  }
}
```

The `scopes` of `apiary.config.ts` lists the same names for the build,
which fails for an endpoint that asks for a scope outside the list. It
checks the endpoints of the presets too, which the declaration does not
reach:

```ts
export default defineConfig({
  security: "bearer",
  scopes: ["users:read", "users:write"],
});
```

## Exceptions

An endpoint answers with the exceptions that it declares, and with no other. An
exception is a class with a code and a status. `open-apiary` has one for each
common status, and `apiary.exception` makes one of your own, in a file under
`exceptions/`:

```ts
import { apiary, BadGatewayException } from "open-apiary";
import { z } from "zod";

export class UserNotFound extends apiary.exception("user_not_found", 404, {
  extensions: z.object({ id: z.uuid() }),
}) {}

export default apiary
  .GET("/users/{id}", { path: z.object({ id: z.uuid() }) }, User)
  .handle(async (ctx, input) => {
    const user = await ctx.resolve(UsersContract).find(input.path.id);
    if (user === undefined) {
      throw new UserNotFound({ id: input.path.id }, "no user has this id");
    }
    return user;
  })
  .withExceptions(UserNotFound, BadGatewayException);
```

A handler, or a provider under it, throws the exception. The response is a
problem details object, as [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)
defines it, with the media type `application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Not Found",
  "status": 404,
  "detail": "no user has this id",
  "code": "user_not_found",
  "id": "7f0c…"
}
```

An error that the endpoint does not declare is a 500 that says nothing of
the cause, whether it is an exception of another endpoint or any other throw.
The engine hands it to the `onError` of `makeApiary`, which writes it to
the log of the API unless a server sets its own. With no `withExceptions`, an endpoint with a validator may
answer with the 400 of `InvalidInputException`, one that requires a caller with
the 401 of `UnauthorizedException`, and one with scopes with the 403 of
`ForbiddenException`.

The OpenAPI document lists each of these under the `responses` of the
operation, and the 500 of every operation, with one schema for each exception
under `components.schemas`.

A validator with a name, such as `User.meta({ id: "User" })`, is a model:
the document has its schema once under `components.schemas`, and each
endpoint that uses it refers to it.

## Workspace

| Directory                        | Contents                                                         |
| -------------------------------- | ---------------------------------------------------------------- |
| [`packages`](./packages)         | The authoring library, the runtime, the build kit, and the mocks |
| [`integrations`](./integrations) | The h3 integration and the Nuxt module                           |
| [`examples`](./examples)         | A preset, an API package over it, and an h3 server that hosts it |

## Development

```sh
pnpm install
pnpm build
pnpm test
pnpm typecheck
pnpm lint
```

## License

MIT
