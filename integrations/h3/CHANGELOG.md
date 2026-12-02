# @open-apiary/h3

## 0.0.8

### Patch Changes

- [`9fff918`](https://github.com/zoobzio/open-apiary/commit/9fff9185ff7bf5067ab7924e619bb2037eb095b2) Thanks [@zoobzio](https://github.com/zoobzio)! - An endpoint can take a form. It names a `form` validator in place of
  `body`: an object with one member for each field.

  ```ts
  export default apiary
    .POST(
      "/avatars",
      { form: z.object({ name: z.string(), image: z.file() }) },
      Avatar
    )
    .handle((ctx, input) =>
      ctx.resolve(AvatarsContract).store(input.form.name, input.form.image)
    );
  ```

  The request is a `multipart/form-data` body, or an
  `application/x-www-form-urlencoded` one, and the OpenAPI document says so:
  both media types, and `multipart/form-data` alone when a field is a file.
  A field arrives as text, a file is a `File`, and a field whose validator is
  a `z.array()` is a list even with one value. A request with any other body
  is a 415, which the document lists for the endpoint.

  `RawInput` has a `form` member for an integration to fill, as a `FormData`
  or an object of fields. The h3 route fills it, and so the Nuxt module does.
  An `Issue` of an invalid input can have `"form"` as its `in`.

- Updated dependencies []:
  - open-apiary@0.0.8

## 0.0.7

### Patch Changes

- Updated dependencies []:
  - open-apiary@0.0.7

## 0.0.6

### Patch Changes

- [`a3736b6`](https://github.com/zoobzio/open-apiary/commit/a3736b644b11c58155fefdd1ce97486cb6cd57f5) Thanks [@zoobzio](https://github.com/zoobzio)! - What an endpoint declares and answers with is now an exception, in every
  name. An error is what is left: a throw that no endpoint declares, and the
  faults that the packages themselves report.

  - `apiary.error` is `apiary.exception`, and `defineError` is
    `defineException`;
  - `withErrors` is `withExceptions`, and the `errors` of a definition is
    `exceptions`;
  - `ApiaryError` is `ApiaryException`, with `isApiaryException`,
    `isExceptionClass`, and `exceptionsOf`;
  - the types `ErrorSpec`, `ErrorOptions`, `ErrorArgs`, and `ErrorClass` are
    `ExceptionSpec`, `ExceptionOptions`, `ExceptionArgs`, and
    `ExceptionClass`;
  - each stock class changes its suffix: `NotFoundError` is
    `NotFoundException`, `InvalidInputError` is `InvalidInputException`, and
    so on for all of them;
  - the source directory `errors/` is `exceptions/`, the build writes
    `exceptions.mjs`, a package exports it as `./exceptions`, and the manifest
    lists the codes under `exceptions`;
  - `UndeclaredError` is `UndeclaredExceptionError`.

  The responses do not change: each `code`, `internal_error` among them, and
  the `errors` extension of an invalid input are as before. `onError` keeps
  its name, and so do the errors that are no exception, such as
  `InvalidSourceError` and `DisposedError`.

  A build of this version does not read the `errors` of a manifest that an
  earlier one wrote, so a preset is built again with it.

- Updated dependencies [[`a3736b6`](https://github.com/zoobzio/open-apiary/commit/a3736b644b11c58155fefdd1ce97486cb6cd57f5), [`088414a`](https://github.com/zoobzio/open-apiary/commit/088414ac98a2fd02bbd8dcd2b052425fac297669), [`a3736b6`](https://github.com/zoobzio/open-apiary/commit/a3736b644b11c58155fefdd1ce97486cb6cd57f5)]:
  - open-apiary@0.0.6

## 0.0.5

### Patch Changes

- Updated dependencies [[`c077701`](https://github.com/zoobzio/open-apiary/commit/c077701c8eebd3ba6907cc2e1b09b2c3d2dd4247)]:
  - open-apiary@0.0.5

## 0.0.4

### Patch Changes

- [`75a19b9`](https://github.com/zoobzio/open-apiary/commit/75a19b9e4cec65e12b7bdf98090dd5ae769c4358) Thanks [@zoobzio](https://github.com/zoobzio)! - An endpoint answers with the errors that it declares, as RFC 9457 problem
  details, and with a 500 for any other. An endpoint can require a caller,
  and a request with none is a 401.

  - `apiary.error(code, status, options)` makes the class of an error, with a
    `title`, a `type`, and a validator of its `extensions`. The package has a
    class for each common status, such as `NotFoundError` and
    `BadGatewayError`. `new ApiaryError(status, message, body)` is gone.
  - `withErrors` takes the classes, `withErrors(UserNotFound, BadGatewayError)`,
    and no longer a map of validators by status.
  - An error response is a problem details object, with the media type
    `application/problem+json`: `type`, `title`, `status`, `detail`, `code`,
    and the extensions of the error. The bodies of the 400 and the 403 of the
    core changed with it: the issues of an invalid input are under `errors`,
    each with `in`, `pointer`, and `detail`.
  - `respond` answers with a 500 that says nothing of the cause for an error
    that the endpoint does not declare, and throws for nothing but an unknown
    id. The `onError` option of `makeApiary` takes each such error, and the
    default writes it with `console.error`. A `Result` has `headers`.
  - `InvalidOutputError` is no `ApiaryError`. `ForbiddenError`,
    `InvalidInputError`, and `Issue` are exports of `@open-apiary/schema`.
  - The OpenAPI document lists the errors of each operation: those of
    `withErrors`, a 400 for an endpoint with a validator, a 403 for one with
    scopes, and a 500. Each error has one schema under `components.schemas`.
    The build fails for an error that breaks a rule. `REASONS` is an export
    of `@open-apiary/schema`, and no longer of the kit.
  - The h3 handler sends the headers of the answer, and no error of an
    endpoint reaches h3.
  - `withAuth()` makes an endpoint require a caller with no scope, and
    `withScopes` requires one too. A request with no caller is `undefined`,
    and no longer a caller with no scopes: `invoke` and `respond` take
    `Caller | undefined`, and the `callerOf` of the h3 handler returns
    `undefined` for a request that no middleware describes. The core answers
    such an endpoint with the 401 of `UnauthorizedError` for a request with
    no caller, where it answered 403. The `challenge` option of `makeApiary`
    is the `WWW-Authenticate` of a 401.
  - `ctx.caller` is `Caller | undefined`. It is a `Caller` in a handler that
    `handle` takes after `withAuth` or `withScopes`. An API declares the
    members of a caller once, with
    `declare module "open-apiary" { interface Caller { … } }`.
  - The document lists the scheme of the config under the `security` of an
    operation with `withAuth`, with no scope, and the 401 of each operation
    that requires a caller. The build fails for `withAuth` with no `security`
    in the config.

- Updated dependencies [[`75a19b9`](https://github.com/zoobzio/open-apiary/commit/75a19b9e4cec65e12b7bdf98090dd5ae769c4358)]:
  - open-apiary@0.0.4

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
