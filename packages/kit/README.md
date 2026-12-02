# @open-apiary/kit

The build kit. `apiary build` takes the endpoints, the providers, the
contracts, and the types of an API from the fixed layout of its source
directory, derives the OpenAPI document, and writes one module for each
route with a manifest of them.

## Install

```sh
pnpm add -D @open-apiary/kit
```

## Layout

```
apiary.config.ts      the presets, the security scheme, the OpenAPI info
src/
  endpoints/          the endpoints, as the default or the named exports of a file
  providers/          one provider class in each file, as its default export
  contracts/          the contracts of the providers, as named exports
  exceptions/         the exception classes of the API, as named exports
  types/              the interfaces of the contracts
```

Each directory is optional, and each has one rule:

- `endpoints/` holds the endpoints. A file exports one as its default
  export, or several by name, so the endpoints that share a validator can
  share a file. An export that is no endpoint is left alone. The
  kit imports every `.ts`, `.mts`, `.js`, and `.mjs` file under it through
  jiti, at every depth. The route is in the code of the endpoint: the path
  of the file means nothing.
- `providers/` holds one provider in each file, as its default export: a
  class whose static `contract` is the contract that it fills. Two files
  for one contract fail the build.
- `contracts/` holds the contracts, as named exports. The build exports
  every export of every file from one module, so a name is in one file.
- `exceptions/` holds the exception classes of the API, as named exports: each one
  extends what `apiary.exception` makes. The build checks every class, whether
  an endpoint declares it or not, and exports every export of every file
  from one module, so a name is in one file and a code in one class.
- `types/` holds the interfaces of the contracts, and any other type that a
  consumer needs. The build exports the types and runs no file.

Under each directory, the build skips a file or a directory whose name
starts with `_` or with a dot, and a file named `*.test.*` or `*.spec.*`.
A helper or a test can so sit beside the code. Any other file is what its
directory holds, or the build fails and names it.

A file outside the directories of the layout, such as `src/schemas.ts`, is not
scanned. It reaches the output through the imports of an endpoint or a
provider.

```ts
// src/types/clock.ts
export interface Clock {
  now(): Date;
}

// src/contracts/clock.ts
import type { Clock } from "../types/clock";
import { apiary } from "open-apiary";

export const ClockContract = apiary.contract<Clock>("clock");

// src/providers/clock.ts
import type { Clock } from "../types/clock";
import { ClockContract } from "../contracts/clock";

export default class SystemClock implements Clock {
  static readonly contract = ClockContract;

  now(): Date {
    return new Date();
  }
}

// src/endpoints/time.ts
import { ClockContract } from "../contracts/clock";

export default apiary
  .GET("/time", {}, z.object({ time: z.iso.datetime() }))
  .handle((ctx) => ({ time: ctx.resolve(ClockContract).now().toISOString() }));
```

A class is a singleton. With `static readonly perLifetime = true`, each call
builds its own, from the context of the call. See
[`@open-apiary/container`](../container).

## Config

`apiary.config.ts` is optional. It holds what is not a location:

```ts
import { defineConfig } from "@open-apiary/kit";

export default defineConfig({
  presets: ["@acme/auth-api"],
  security: "bearer",
  openapi: {
    info: { title: "Example API" },
    servers: [{ url: "/api" }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
    },
  },
});
```

```sh
apiary build
```

- `source` is the source directory. The default is `./src`.
- `outDir` is where the build writes. The kit owns it and empties it first.
  The default is `.dist`.
- `openapi` sets parts of the document. It merges last, so each member
  wins. `info` defaults to the name and the version of the `package.json`.
- `security` names the scheme that scopes bind to. An endpoint with scopes
  requires it. The scheme must be in `openapi.components.securitySchemes`.
- `scopes` lists every scope that an endpoint may ask for. With it, the
  build fails for an endpoint, of the source or of a preset, that asks for
  a scope outside the list. Without it, an endpoint asks for any scope. The
  list comes from where the server takes its scopes, such as the
  `scopes_supported` of the OAuth 2.0 Protected Resource Metadata of the
  API (RFC 9728).
- `presets` lists the packages whose APIs this one takes in. See
  [Presets](#presets).

The build writes:

- `manifest.json`, the data of each endpoint: `id`, `method`, `route`,
  `status`, `scopes`, and `tags`. A framework integration reads it at build
  time and registers one route for each entry, with no load of the code. It
  also lists the key of each contract of the API, under `contracts`, and
  of each one that a provider fills, under `providers`, and the code of each
  exception class, under `exceptions`.
- `routes/<id>.mjs`, one module for each endpoint. Its default export is
  the endpoint, whatever the name of its export in the source.
- `_chunks/*.mjs`, the code that two or more routes import, such as a
  source file that exports two endpoints. Each shared
  module is written once, so the routes that import it share one instance
  at runtime.
- `index.mjs`, the bundle. Its default export is `{ endpoints }`, keyed by
  operation id. Each entry has the data of the manifest and a `load` that
  imports the route module. The bundle itself imports no endpoint.
- `contracts.mjs`, every contract of the source and of the presets. The
  routes import the same code.
- `providers.mjs`, the list of the provider classes of the presets and of
  the source. The bundle holds the same list under `providers`, and
  `makeApiary` provides each class to its container.
- `exceptions.mjs`, every exception class of the source and of the presets. An
  endpoint of a later layer imports one to throw it and to declare it.
- `types.d.mts`, every type under `types/` and of the presets, with an
  empty `types.mjs` beside it.
- `openapi.json`, the document.
- `openapi.d.ts`, the types of the document: the `paths`, the `operations`,
  and the `components` that `openapi-typescript` writes. The package exports
  them as `./openapi`, so a client has them with the document and generates
  nothing:

  ```ts
  import type { paths } from "@acme/api/openapi";
  import createClient from "openapi-fetch";

  const client = createClient<paths>({ baseUrl: "/api" });
  ```

Each module has a declaration beside it. The dependencies of the package
stay external.

The package exports what the build wrote. The build checks the `exports` of
`package.json` before it writes, and fails with `InvalidPackageError` and
the entries to set when a file of the output has no entry. The check reads
where an entry points, so a package can hold a build under a sub-path:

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

The generated modules are under `.apiary/`. A build empties the directory
first. Add `.apiary` to `.gitignore`.

## Presets

A preset is a package that `apiary build` wrote. Every build is one: there
is no other format. A config lists the presets of its API by package name:

```ts
export default defineConfig({
  presets: ["@acme/auth-api", "@acme/billing-api"],
});
```

The presets are layers, in the order of the list, and the source is the
layer over them. The build takes from each preset:

- **Its endpoints.** Each one is a route of this API: the manifest, the
  bundle, and the OpenAPI document list it beside the endpoints of the
  source. The route module is one line that exports the route module of
  the preset again, so the output holds no copy of the preset. The document
  is derived again from the endpoints, so their scopes bind to the
  `security` scheme of this config.
- **Its providers.** The classes that the preset ships fill its contracts in
  one container, so a handler of the source resolves a provider of a preset
  as the handlers of the preset do, and gets the same instance. A handler
  of the preset resolves a provider of the source the same way.
- **Its contracts, its exceptions, and its types.** `contracts.mjs`,
  `exceptions.mjs`, and `types.d.mts` export
  them with those of the source, so a later layer imports each from one
  package.

A later layer takes a contract of an earlier one. To fill a contract that a
preset leaves open, or to replace the class that it ships, put a class
under `providers/`:

```ts
// src/providers/mailer.ts
import type { Mailer } from "@acme/auth-api/types";
import { MailerContract } from "@acme/auth-api/contracts";

export default class QueuedMailer implements Mailer {
  static readonly contract = MailerContract;

  send(message: Message): void { … }
}
```

A build can leave a contract open for the layer over it. The app that
mounts the last one cannot: `makeApiary` holds the key of each contract,
and its `check` throws `UnfilledContractsError` for those with no class.
The h3 router and the Nuxt module run it at startup.

An endpoint of the source replaces an endpoint of a preset with the same
operation id, or with the same method and route. Two presets that share one
fail the build, as two files of the source do.

A project with presets needs no source directory. The API is then the
presets and no more.

A preset is a dependency or a peer dependency of the project, since the
output imports it. Its `exports` list `./manifest.json`, `./routes/*`, and,
when the build wrote them, `./providers`, `./contracts`, `./exceptions`, and
`./types`.
A preset takes `open-apiary` and `zod` as peer dependencies, so the server
runs one copy of each. A contract that a preset leaves open, such as a
database, is for the server to register a class under, as with any API.

A preset can be a sub-path of a package, so one package ships several
APIs. `presets: ["@acme/apis/auth"]` takes the build that `@acme/apis`
lists under `./auth/manifest.json`, `./auth/routes/*`, `./auth/providers`,
and `./auth/contracts` of its `exports`. The dependency is the package,
`@acme/apis`.

The build fails with `InvalidPresetError` when the project does not depend
on a preset, when its manifest does not resolve, or when a route module is
not the endpoint that the manifest lists.

## Rules

The build fails with `InvalidSourceError` when:

- a file under `endpoints/` exports no endpoint, or has a default export
  that is not one;
- a file under `providers/` has no class with a static `contract` as its
  default export, or two files fill one contract;
- a file under `contracts/` exports no contract, exports one by default, or
  shares the name of an export or the key of a contract with another file;
- a file under `exceptions/` exports no exception class, exports one by default,
  shares the name of an export or the code of an exception with another file,
  or exports a class with a status outside 400 to 599, an extension with a
  reserved name, or a header that is not in lower case;

- an endpoint has no handler;
- two endpoints share a method and a route, or two routes of one method
  differ only in the name of a parameter;
- the `path` validator does not match the parameters of the route;
- an operation id has a character other than a letter, a digit, `_`, or
  `-`, because the id names the route module;
- two endpoints share an operation id, in any case of the letters;
- an endpoint requires a caller, with `withAuth` or with scopes, and the
  config has no `security`;
- an endpoint asks for a scope that the `scopes` of the config does not
  list;
- a validator has no JSON Schema form;
- two validators share an `id`, or a validator that refers to itself has
  none;
- a member of `withExceptions` is no class of an exception, or the status of one is
  not from 400 to 599, or is the success status of the endpoint;
- the extensions of an exception have a member that the problem has already:
  `type`, `title`, `status`, `detail`, `instance`, or `code`;
- two exceptions of the API share a code and differ.

The document lists the exceptions of each operation under `responses`, as
`application/problem+json`: the classes of `withExceptions`, a 400 for an
endpoint with a validator, a 415 for one that takes a form, a 401 for one
that requires a caller, a 403 for one with scopes, and a 500. The schema
of each exception is under `components.schemas`, named after its code:
`user_not_found` is `UserNotFoundProblem`. Several exceptions of one status
are a `oneOf`.

A validator with a name is a model. The name is the `id` of its zod
metadata:

```ts
export const User = z
  .object({ id: z.uuid(), name: z.string() })
  .meta({ id: "User" });
```

The document has the schema of a model once, under `components.schemas`,
and every request body, response, and parameter that uses the validator, at
any depth, refers to it: `z.array(User)` is an array of
`#/components/schemas/User`. A validator with no name stays in the place
that uses it. A request and a response can read one validator in two ways,
because a member with a default is optional in a request and present in a
response. When they differ, the response keeps the name and the request
takes `UserInput`. The build fails when two validators share an id, when a
model has the name of the component of an exception, and when a validator
that refers to itself has no name.

The metadata of a validator goes to its schema: `title`, `description`,
`examples`, `deprecated`, and any other member of `.meta({ … })`, such as
an `x-` extension. For a member of `path`, `query`, or `headers`, the
`description` and the `deprecated` are those of the parameter itself, and
leave its schema:

```ts
query: z.object({
  limit: z.number().meta({ description: "Max rows", examples: [10] }),
});
// { name: "limit", in: "query", description: "Max rows",
//   schema: { type: "number", examples: [10] } }
```

A parameter that is a model takes the description of the model, which
keeps it.

The operation id is derived from the method and the route: `GET /users/{id}`
is `getUsersById`. `withSpec({ operationId })` replaces it. The id is the
name of the route module and the name of the operation in the document, so
a client that is generated from the document follows it. A change of an id
is a breaking change of the package.

## API

`generate(config, { cwd })` runs the scan and the validation and returns
the endpoints and the document. It writes nothing. `build({ root, config })`
runs the whole build. `derive`, `entry`, `manifest`, `scan`,
`scanProviders`, `scanContracts`, `validateConfig`, and `validateSource` are
the steps. `exportsOf` and `checkExports` are those of the `package.json`.
`readPresets`, `loadPreset`, and `compose` are those of the presets.
