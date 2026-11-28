# @open-apiary/example-api

An API package that `apiary build` turns into route modules. It is a small
user directory: five endpoints over three plain modules. It is the shape of
an API package for a product: endpoints as default exports, a config that
names the source, and nothing inferred from the folders.

## Layout

```
apiary.config.ts      the kit config: the source, the output, the OpenAPI info, the security scheme
src/schemas.ts        the zod schemas that the endpoints share
src/health.ts         GET /health
src/users/list.ts     GET /users
src/users/get.ts      GET /users/{id}
src/users/create.ts   POST /users
src/users/remove.ts   DELETE /users/{id}
src/services/clock.ts the clock
src/services/users.ts the directory, in memory
src/services/audit.ts the audit trail
```

The modules under `src/services` are plain code that the endpoints import.
open-apiary knows nothing of them. The build writes a module that two
routes import once, in a shared chunk, so the four user routes hold one
directory.

## Build

```sh
pnpm build
```

The kit writes `.dist/manifest.json`, `.dist/openapi.json`, one
`.dist/routes/<id>.mjs` for each endpoint, and `.dist/index.mjs`, the
bundle. The `exports` of `package.json` list them. The Nuxt module takes the
package name and mounts one route for each endpoint:

```ts
export default defineNuxtConfig({
  modules: ["@open-apiary/nuxt"],
  openApiary: { package: "@open-apiary/example-api" },
});
```
