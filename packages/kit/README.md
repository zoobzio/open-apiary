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

The build writes:

- `manifest.json`, the data of each endpoint: `id`, `method`, `route`,
  `status`, `scopes`, and `tags`. A framework integration reads it at build
  time and registers one route for each entry, with no load of the code.
- `routes/<id>.mjs`, one module for each endpoint. Its default export is
  the endpoint.
- `_chunks/*.mjs`, the code that two or more routes import. Each shared
  module is written once, so the routes that import it share one instance
  at runtime.
- `index.mjs`, the bundle. Its default export is `{ endpoints }`, keyed by
  operation id. Each entry has the data of the manifest and a `load` that
  imports the route module. The bundle itself imports no endpoint.
- `contracts.mjs`, the contracts of the services, when the config names a
  contracts file. The routes import the same module.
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
    "./manifest.json": "./.dist/manifest.json",
    "./openapi.json": "./.dist/openapi.json"
  }
}
```

The generated entry module is at `.apiary/index.ts`. Add `.apiary` to
`.gitignore`.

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
`validateConfig`, and `validateSource` are the steps.
