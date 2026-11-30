# @open-apiary/example-api

An API package that `apiary build` turns into route modules. It is a small
user directory: five endpoints of its own, and one that a preset adds. It is the shape of
an API package for a product: endpoints as default exports, a config that
names the source, and nothing inferred from the folders.

## Layout

```
apiary.config.ts      the kit config: the source, the preset, the output, the OpenAPI info, the security scheme
src/schemas.ts        the zod schemas that the endpoints share
src/contracts.ts      the contracts of the services: the directory, the audit trail
src/health.ts         GET /health
src/users/list.ts     GET /users
src/users/get.ts      GET /users/{id}
src/users/create.ts   POST /users
src/users/remove.ts   DELETE /users/{id}
```

The API names two services by contract, in `src/contracts.ts`: the user
directory and the audit trail. A handler gets one with
`ctx.resolve(Users)`. The package holds no class for them. The server that
hosts the API registers one under each contract, so one server keeps the
users in memory and another in a database. The build writes the contracts
as `contracts.mjs`, and the package exports it as `./contracts`.

The config lists [`@open-apiary/example-preset`](../preset) under `presets`.
The preset adds `GET /time` to the API, its `Clock` contract to
`contracts.mjs`, and the class that it ships for the clock to the bundle.
`src/health.ts` resolves the same clock with `ctx.resolve(Clock)`, and no
server registers a class for it.

## Build

```sh
pnpm build
```

The kit writes `.dist/manifest.json`, `.dist/openapi.json`, one
`.dist/routes/<id>.mjs` for each endpoint, `.dist/services.mjs`, and
`.dist/index.mjs`, the bundle. The `exports` of `package.json` list them. The Nuxt module takes the
package name and mounts one route for each endpoint:

```ts
export default defineNuxtConfig({
  modules: ["@open-apiary/nuxt"],
  openApiary: { package: "@open-apiary/example-api" },
});
```
