# @open-apiary/example-api

An API package that `apiary build` turns into route modules. It is a small
user directory: six endpoints of its own, and one that a preset adds. It is
the shape of an API package for a product: a source directory with the
fixed layout, and a config that names no file.

## Layout

```
apiary.config.ts                the preset, the OpenAPI info, the security scheme
src/schemas.ts                  the zod schemas that the endpoints share
src/exceptions/users.ts         UserNotFound, the exception of a missing user
src/types/users.ts              the interface of the user directory
src/types/audit.ts              the interfaces of the audit trail
src/types/caller.ts             what a caller has beside the scopes
src/contracts/users.ts          UsersContract
src/contracts/audit.ts          AuditContract, TrailContract
src/providers/users.ts           MemoryUsers, a singleton that extends Provider
src/providers/audit.ts           RequestAudit, one for each call
src/providers/trail.ts           MemoryTrail, a singleton
src/endpoints/health.ts         GET /health
src/endpoints/audit.ts          GET /audit
src/endpoints/me.ts             GET /me, which requires a caller
src/endpoints/users/list.ts     GET /users
src/endpoints/users/get.ts      GET /users/{id}
src/endpoints/users/create.ts   POST /users
src/endpoints/users/remove.ts   DELETE /users/{id}
```

A provider is three files. `src/types/users.ts` holds the interface,
`src/contracts/users.ts` the contract that names it, and
`src/providers/users.ts` the class that fills the contract: its default
export, with `static readonly contract = UsersContract`. A handler gets the
provider with `ctx.resolve(UsersContract)`. No file lists the providers: the
build takes every file under `providers/`.

`RequestAudit` has `static readonly perLifetime = true`. Each call builds its
own from the context of the call, so it knows the caller. It resolves the
trail, a singleton, in its constructor, and its `dispose` writes the notes
of the call there when the handler ends. `GET /audit` reads the trail.

`src/schemas.ts` is outside the directories of the layout, so the build
does not scan it. It reaches the output through the endpoints that import
it. `src/exceptions/users.ts` is under `exceptions/`: the build checks
`UserNotFound` and exports it from `.dist/exceptions.mjs`. `GET /users/{id}` and `DELETE /users/{id}` declare
`UserNotFound` with `withExceptions` and throw it for a missing user, and the
response is a problem details object with the id of the request.

The config lists [`@open-apiary/example-preset`](../preset) under `presets`.
The preset is a layer under the source: it adds `GET /time`, its
`ClockContract`, its `Clock` type, and the class that fills the contract.
`src/endpoints/health.ts` resolves the same clock with
`ctx.resolve(ClockContract)`, and this package holds no class for it.

## Build

```sh
pnpm build
```

The kit writes `.dist/manifest.json`, `.dist/openapi.json`, one
`.dist/routes/<id>.mjs` for each endpoint, `.dist/contracts.mjs`,
`.dist/exceptions.mjs`,
`.dist/providers.mjs`, `.dist/types.d.mts`, and `.dist/index.mjs`, the
bundle. The `exports` of `package.json` list them, and the build fails if
one is missing. The Nuxt module takes the package name and mounts one route
for each endpoint:

```ts
export default defineNuxtConfig({
  modules: ["@open-apiary/nuxt"],
  openApiary: { package: "@open-apiary/example-api" },
});
```
