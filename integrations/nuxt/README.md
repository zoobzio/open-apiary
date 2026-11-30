# @open-apiary/nuxt

The Nuxt module for open-apiary. It mounts a package that `apiary build`
produced, with one server route for each endpoint.

## Install

```sh
pnpm add @open-apiary/nuxt open-apiary @acme/api
```

## Setup

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ["@open-apiary/nuxt"],
  openApiary: { package: "@acme/api", base: "/api" },
});
```

- `package` names the package that `apiary build` produced. It exports
  `./manifest.json`, `./openapi.json`, and `./routes/*`.
- `base` is the path the API mounts at. The default is `/api`.
- `services` is the file that registers the service classes of the API,
  relative to the root of the app. Its default export takes the service.
  The module calls it once, when the server makes the service.

```ts
// server/services.ts
import type { Apiary } from "open-apiary";
import { Users } from "@acme/api/contracts";

export default (apiary: Apiary) => {
  apiary.register(Users, PostgresUsers);
};
```

The module reads the manifest of the package at build time. It makes one
`Apiary` service for the server, in a virtual module, over the data of the
manifest and one dynamic import for each route module of the package. Then
it registers:

- One lazy server handler for each endpoint, under its method and its
  route: `GET /users/{id}` is `GET <base>/users/:id`. The handler is the
  `defineApiaryRoute` of `@open-apiary/h3` over the service. Nitro writes
  one chunk for each endpoint, and the service loads it at the first
  request to its route. The handler reads the path parameters, the query,
  the headers, and the body, and the service runs the call. An
  `ApiaryError` becomes a response with its status and body.
- `GET <base>/openapi.json`, the document of the package.
- `GET <base>/docs`, a Scalar page over it.
- `<base>/**`, which answers 404 for a request that no endpoint takes. The
  module leaves it out when the base is the root, where it would take the
  pages of the app.

When the manifest lists services, the module also imports `<package>/services`
and hands the list to the service, so the classes that the API and its
presets ship fill their contracts. The package then exports `./services`.

The module reads the built package, so run `apiary build` before the build
of the app, and again after a change of the API.

## The caller

Each handler reads the caller from `event.context.apiary.caller`. A server
middleware sets it from the request:

```ts
// server/middleware/auth.ts
export default defineEventHandler((event) => {
  const token = getHeader(event, "authorization");
  event.context.apiary = {
    caller: { scopes: scopesOf(token), subject: subjectOf(token) },
  };
});
```

Without a middleware, the caller has no scopes, and an endpoint with scopes
answers 403.
