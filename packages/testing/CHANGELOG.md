# @open-apiary/testing

## 0.0.3

### Patch Changes

- [`822006f`](https://github.com/zoobzio/open-apiary/commit/822006f0a07df58173bceef878a801f1a347da74) Thanks [@zoobzio](https://github.com/zoobzio)! - The source of an API has a fixed layout, and the config names no file.

  - `src/endpoints/` holds one endpoint in each file, `src/services/` one
    service class in each file, `src/contracts/` the contracts, and
    `src/types/` the interfaces. `source` defaults to `./src`, and
    `apiary.config.ts` is optional. The `contracts` and `services` members of
    the config are gone.
  - A service is the default export of its file: a class whose static
    `contract` names the contract that it fills. `apiary.services()` is gone.
  - The build fails for a file under `endpoints/` or `services/` that is not
    what its directory holds. It skips a name that starts with `_`, and a
    `*.test.*` or `*.spec.*` file.
  - The build writes a types module, `<package>/types`, and checks that the
    `exports` of `package.json` point at every file that it writes.
  - The manifest and the bundle list the key of each contract.
    `apiary.check()` throws `UnfilledContractsError` for a contract that no
    class fills, and the h3 router and the Nuxt module run it at startup.
  - The Nuxt module has no `services` option: the package holds the classes.

- Updated dependencies [[`822006f`](https://github.com/zoobzio/open-apiary/commit/822006f0a07df58173bceef878a801f1a347da74)]:
  - open-apiary@0.0.3

## 0.0.2

### Patch Changes

- Updated dependencies []:
  - open-apiary@0.0.2

## 0.0.1

### Patch Changes

- [`50bd3e4`](https://github.com/zoobzio/open-apiary/commit/50bd3e4265f56a644e581d2209bb9f0e2ec257a5) Thanks [@zoobzio](https://github.com/zoobzio)! - The core is a service. `makeApiary(bundle, options)` makes an `Apiary` over the bundle that `apiary build` wrote: it lists the endpoints, loads each one at its first call, and runs the calls with `invoke` and `respond`. `authorize` and `document` are options of the service. `@open-apiary/testing` adds `mockApiary`.

  Breaking: the h3 integration wraps the service. `createApiaryRouter(apiary, options)` and `defineApiaryRoute(apiary, id, options)` take a service in place of a bundle or an endpoint, and no longer take `authorize` or `document`. `RouteSource` is gone. The Nuxt module makes one service in the `#open-apiary/engine` virtual module, and each route handler is made over it.

- [`6010118`](https://github.com/zoobzio/open-apiary/commit/601011820891d09179a0a6d2d670894680ce7866) Thanks [@zoobzio](https://github.com/zoobzio)! - The first pass of open-apiary: the `apiary` endpoint builder, the stateless `invoke` runtime that checks the scopes and validates the input and the output of one endpoint, the `apiary build` kit that scans a source directory and writes one module for each route, a manifest, a lazy bundle, and the OpenAPI document, the testing mocks, the h3 integration that serves one endpoint with `defineApiaryRoute` or a bundle with `createApiaryRouter`, and the Nuxt module that reads the manifest and mounts one lazy server route for each endpoint with `/openapi.json` and `/docs`.

- Updated dependencies [[`1c5528c`](https://github.com/zoobzio/open-apiary/commit/1c5528c7a85ec0bf059496d49d5b8df0d75a9aa7), [`50bd3e4`](https://github.com/zoobzio/open-apiary/commit/50bd3e4265f56a644e581d2209bb9f0e2ec257a5), [`6010118`](https://github.com/zoobzio/open-apiary/commit/601011820891d09179a0a6d2d670894680ce7866), [`c7033b6`](https://github.com/zoobzio/open-apiary/commit/c7033b62771e838b8ae4207bf1250151d1783abf)]:
  - open-apiary@0.0.1
