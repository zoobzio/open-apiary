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

An endpoint is the default export of a module. The route, the validators,
and the output validator are the arguments. The handler and the metadata are
method calls:

```ts
import { apiary } from "open-apiary";
import { z } from "zod";

import { User } from "../schemas";
import { users } from "../services/users";

export default apiary
  .GET("/users/{id}", { path: z.object({ id: z.uuid() }) }, User)
  .handle((_ctx, input) => users.find(input.path.id))
  .withScopes("users:read")
  .withTags("users")
  .withSpec({ summary: "Get a user" });
```

The folder structure means nothing. `apiary.config.ts` names the source
directory, and the kit imports every module under it. A module whose
default export is an endpoint becomes a route:

```ts
import { defineConfig } from "@open-apiary/kit";

export default defineConfig({
  source: "./src",
  outDir: ".dist",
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
  openapi.json       the OpenAPI document
```

Each module has a declaration beside it. The package exports them:

```json
{
  "exports": {
    ".": { "types": "./.dist/index.d.mts", "import": "./.dist/index.mjs" },
    "./routes/*": {
      "types": "./.dist/routes/*.d.mts",
      "import": "./.dist/routes/*.mjs"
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
`apiary build` wrote, and the config lists it by name:

```ts
export default defineConfig({
  source: "./src",
  presets: ["@acme/auth-api"],
});
```

The build adds the endpoints of each preset to the routes and to the
document. The services that a preset ships travel in the bundle and fill
its contracts in the one container of the service, so a handler of the API
resolves them as the handlers of the preset do.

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
