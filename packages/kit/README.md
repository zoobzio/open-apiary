# @open-apiary/kit

The build kit. `apiary build` reads `apiary.config.ts`, imports every module
under the source directory, keeps the endpoints, derives the OpenAPI
document, and writes one module for each route with a manifest of them.

## Install

```sh
pnpm add -D @open-apiary/kit
```

## Usage

```ts
// apiary.config.ts
import { defineConfig } from "@open-apiary/kit";

export default defineConfig({
  source: "./src",
  outDir: ".dist",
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

- `source` is the directory to scan. The kit imports every `.ts`, `.mts`,
  `.js`, and `.mjs` file under it through jiti. A default export that is an
  endpoint becomes a route module. Every other file is ignored, and reaches
  the output only through the imports of an endpoint. The structure of the
  directory means nothing.
- `outDir` is where the build writes. The kit owns it and empties it first.
  The default is `.dist`.
- `openapi` sets parts of the document. It merges last, so each member
  wins. `info` defaults to the name and the version of the `package.json`.
- `security` names the scheme that scopes bind to. An endpoint with scopes
  requires it. The scheme must be in `openapi.components.securitySchemes`.
- `contracts` is the file that exports the contracts of the services, such
  as `./src/contracts.ts`. The build writes it as `contracts.mjs`, so a
  server imports the contracts from the package and registers a class under
  each. Without it, the build writes no contracts module.
- `services` is the file that exports the services of the API, such as
  `./src/services.ts`: the classes that the API ships for its own
  contracts. Its default export is a set that `apiary.services()` makes.
- `presets` lists the packages whose APIs this one takes in. See
  [Presets](#presets).

The build writes:

- `manifest.json`, the data of each endpoint: `id`, `method`, `route`,
  `status`, `scopes`, and `tags`. A framework integration reads it at build
  time and registers one route for each entry, with no load of the code. It
  also lists the contracts that the services fill, under `services`, and
  says whether the build wrote a contracts module, under `contracts`.
- `routes/<id>.mjs`, one module for each endpoint. Its default export is
  the endpoint.
- `_chunks/*.mjs`, the code that two or more routes import. Each shared
  module is written once, so the routes that import it share one instance
  at runtime.
- `index.mjs`, the bundle. Its default export is `{ endpoints }`, keyed by
  operation id. Each entry has the data of the manifest and a `load` that
  imports the route module. The bundle itself imports no endpoint.
- `contracts.mjs`, the contracts of the services, when the config names a
  contracts file or a preset has one. The routes import the same code.
- `services.mjs`, the list of the sets of services, when the config names a
  services file or a preset has one. The bundle holds the same list under
  `services`, and `makeApiary` provides each class to its container.
- `openapi.json`, the document.

Each module has a declaration beside it. The dependencies of the package
stay external.

The package exports what the build wrote:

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
    "./manifest.json": "./.dist/manifest.json",
    "./openapi.json": "./.dist/openapi.json"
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
  source: "./src",
  presets: ["@acme/auth-api", "@acme/billing-api"],
  services: "./src/services.ts",
});
```

The build takes from each preset:

- **Its endpoints.** Each one is a route of this API: the manifest, the
  bundle, and the OpenAPI document list it beside the endpoints of the
  source. The route module is one line that exports the route module of
  the preset again, so the output holds no copy of the preset. The document
  is derived again from the endpoints, so their scopes bind to the
  `security` scheme of this config.
- **Its services.** The classes that the preset ships fill its contracts in
  one container, so a handler of the source resolves a service of a preset
  as the handlers of the preset do, and gets the same instance.
- **Its contracts.** `contracts.mjs` exports them with those of the
  contracts file, so a server imports every contract from one package.

The order of the list is the order of the sets of services. A later set
rebinds a contract of an earlier one, the set of the config comes last, and
a class that the server registers replaces them all:

```ts
// src/services.ts
import { Mailer } from "@acme/auth-api/contracts";
import { apiary } from "open-apiary";

export default apiary.services().provide(Mailer, QueuedMailer);
```

An endpoint of the source replaces an endpoint of a preset with the same
operation id, or with the same method and route. Two presets that share one
fail the build, as two files of the source do.

A config with presets can leave out `source`. The API is then the presets
and no more.

A preset is a dependency or a peer dependency of the project, since the
output imports it. Its `exports` list `./manifest.json`, `./routes/*`, and,
when the build wrote them, `./services` and `./contracts`.
A preset takes `open-apiary` and `zod` as peer dependencies, so the server
runs one copy of each. A contract that a preset leaves open, such as a
database, is for the server to register a class under, as with any API.

A preset can be a sub-path of a package, so one package ships several
APIs. `presets: ["@acme/apis/auth"]` takes the build that `@acme/apis`
lists under `./auth/manifest.json`, `./auth/routes/*`, `./auth/services`,
and `./auth/contracts` of its `exports`. The dependency is the package,
`@acme/apis`.

The build fails with `InvalidPresetError` when the project does not depend
on a preset, when its manifest does not resolve, or when a route module is
not the endpoint that the manifest lists.

## Rules

The build fails with `InvalidSourceError` when:

- an endpoint has no handler;
- two endpoints share a method and a route, or two routes of one method
  differ only in the name of a parameter;
- the `path` validator does not match the parameters of the route;
- an operation id has a character other than a letter, a digit, `_`, or
  `-`, because the id names the route module;
- two endpoints share an operation id, in any case of the letters;
- an endpoint has scopes and the config has no `security`;
- a validator has no JSON Schema form.

The operation id is derived from the method and the route: `GET /users/{id}`
is `getUsersById`. `withSpec({ operationId })` replaces it. The id is the
name of the route module and the name of the operation in the document, so
a client that is generated from the document follows it. A change of an id
is a breaking change of the package.

## API

`generate(config, { cwd })` runs the scan and the validation and returns
the endpoints and the document. It writes nothing. `build({ root, config })`
runs the whole build. `derive`, `entry`, `manifest`, `scan`,
`validateConfig`, and `validateSource` are the steps. `readPresets`,
`loadPreset`, and `compose` are those of the presets.
