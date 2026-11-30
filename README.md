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
  endpoints/          one endpoint in each file, as its default export
  services/           one service class in each file, as its default export
  contracts/          the contracts of the services, as named exports
  types/              the interfaces of the contracts
```

An endpoint is the default export of a file under `endpoints/`. The route,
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

A service is three files: the interface, the contract that names it, and
the class that fills the contract. The class is the default export of a file
under `services/`, and its static `contract` says which contract it fills:

```ts
// src/types/users.ts
export interface Users {
  find(id: string): User | undefined;
}

// src/contracts/users.ts
export const UsersContract = apiary.contract<Users>("users");

// src/services/users.ts
export default class MemoryUsers implements Users {
  static readonly contract = UsersContract;

  find(id: string) { … }
}
```

A class is a singleton. With `static readonly scoped = true`, each call
builds its own, from the context of the call.

The build fails for a file under `endpoints/` that exports no endpoint, and
for a file under `services/` that exports no such class. It skips a name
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
  services.mjs       the service classes of the API
  types.d.mts        every type under types/
  openapi.json       the OpenAPI document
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
    "./services": {
      "types": "./.dist/services.d.mts",
      "import": "./.dist/services.mjs"
    },
    "./types": {
      "types": "./.dist/types.d.mts",
      "import": "./.dist/types.mjs"
    },
    "./manifest.json": "./.dist/manifest.json",
    "./openapi.json": "./.dist/openapi.json"
  }
}
```

The runtime is one service. `makeApiary` makes it over the bundle. It lists
the endpoints, loads the module of each at its first call, and runs the
calls. It does no HTTP. A framework integration is a wrapper around it: the
integration turns a request into an input and a caller, and sends what the
service answers:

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
service, registers one lazy server handler for each entry, and Nitro splits
the server by endpoint:

```ts
export default defineNuxtConfig({
  modules: ["@open-apiary/nuxt"],
  openApiary: { package: "@acme/api", base: "/api" },
});
```

It serves each endpoint under `/api`, `/api/openapi.json`, and `/api/docs`
with Scalar.

A server with no build step makes the service itself and hands it to the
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
one on the same route, and a service of an earlier one for the same
contract. A handler resolves a service by its contract, whichever layer
holds the class:

```ts
import { MailerContract } from "@acme/auth-api/contracts";

ctx.resolve(MailerContract).send(message);
```

A preset can name a contract and ship no class for it, such as a database.
The API that takes the preset fills it with a file under its own
`services/`. An app mounts one built package and registers no service. It
fails at startup, with the key of each one, when a contract has no class in
any layer.

Under the service is `invoke`. It takes one endpoint and holds no state. It
checks
the scopes of the caller, parses each part of the input, runs the handler,
and parses the output. Each failure is an `ApiaryError` with a status. The
body is typed from the output validator:

```ts
import getUser from "@acme/api/routes/getUsersById";
import { invoke } from "open-apiary";

const { status, body } = await invoke(
  getUser,
  { path: { id } },
  { scopes: ["users:read"] },
);
```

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
