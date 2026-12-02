# @open-apiary/kit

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

- [`b80e408`](https://github.com/zoobzio/open-apiary/commit/b80e4080c0653cc7ddc585b4d483322d4e22db5c) Thanks [@zoobzio](https://github.com/zoobzio)! - A build writes `openapi.d.ts` beside `openapi.json`: the types of the
  document, which `openapi-typescript` makes. A client of the package has
  them with the document, and generates nothing:

  ```ts
  import type { paths } from "@acme/api/openapi";
  import createClient from "openapi-fetch";

  const client = createClient<paths>({ baseUrl: "/api" });
  ```

  The package must export the file. The build fails, with the entry to set,
  until the `exports` of `package.json` have it:

  ```json
  {
    "exports": {
      "./openapi": { "types": "./.dist/openapi.d.ts" }
    }
  }
  ```

  `declaration(document)` is the function that makes the types, for a
  consumer that derives a document without a build. The kit now has
  `typescript` as a peer dependency, version 5 or later.

- Updated dependencies [[`9fff918`](https://github.com/zoobzio/open-apiary/commit/9fff9185ff7bf5067ab7924e619bb2037eb095b2)]:
  - @open-apiary/schema@0.0.8

## 0.0.7

### Patch Changes

- [`c6ac907`](https://github.com/zoobzio/open-apiary/commit/c6ac9076674c34579f2235ffb7d21cff81c3af87) Thanks [@zoobzio](https://github.com/zoobzio)! - A validator with a name is a model of the OpenAPI document. The name is the
  `id` of its zod metadata:

  ```ts
  export const User = z
    .object({ id: z.uuid(), name: z.string() })
    .meta({ id: "User" });
  ```

  The document has the schema once, under `components.schemas`, and every
  request body, response, and parameter that uses the validator refers to it.
  Before, such a validator left a `$defs` member inside the operation, and a
  reference to it that no reader of the document could follow.

  When a request and a response read one model differently, the response
  keeps the name and the request takes the name with `Input` after it. The
  build fails when two validators share an id, when a model has the name of
  the component of an exception, and when a validator that refers to itself
  has no name.

  The `description` and the `deprecated` of a member of `path`, `query`, or
  `headers` are now those of the parameter in the document, where a reader of
  OpenAPI looks for them. Before, they were inside the schema of the
  parameter. The rest of the metadata, `examples` included, stays there.

- Updated dependencies []:
  - @open-apiary/schema@0.0.7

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

- [`088414a`](https://github.com/zoobzio/open-apiary/commit/088414ac98a2fd02bbd8dcd2b052425fac297669) Thanks [@zoobzio](https://github.com/zoobzio)! - A class that fills a contract is now a provider, in every name. The
  runtime that `makeApiary` makes over a bundle, which the documentation
  called a service too, is the engine: `Apiary` and `makeApiary` keep their
  names.

  - the base class `Service` is `Provider`;
  - the types `ServiceClass`, `ContractedService`, and `AnyService` are
    `ProviderClass`, `ContractedProvider`, and `AnyProvider`, and `isService`
    is `isProvider`;
  - the errors of the container change their names:
    `UnregisteredServiceError` is `UnregisteredProviderError`, and so on for
    `DuplicateProviderError`, `CircularProviderError`, and
    `CaptiveProviderError`;
  - the class `ContainerService` is `ContainerProvider`;
  - the source directory `services/` is `providers/`, the build writes
    `providers.mjs`, a package exports it as `./providers`, and the manifest
    and the bundle list them under `providers`;
  - in the kit, `scanServices` is `scanProviders`, `FoundService` is
    `FoundProvider`, and the `services` of a `Kit` is `providers`.

  `container.register` and `container.provide` keep their names. The
  responses do not change: `ServiceUnavailableException` and its
  `service_unavailable` are as before.

  A build of this version does not read the `services` of a manifest that an
  earlier one wrote, so a preset is built again with it.

- [`a3736b6`](https://github.com/zoobzio/open-apiary/commit/a3736b644b11c58155fefdd1ce97486cb6cd57f5) Thanks [@zoobzio](https://github.com/zoobzio)! - An API declares its scopes once, and `withScopes` takes no other:

  ```ts
  declare module "open-apiary" {
    interface Vocabulary {
      scope: "users:read" | "users:write";
    }
  }
  ```

  The `scopes` of `apiary.config.ts` lists them for the build, which fails
  for an endpoint, of the source or of a preset, that asks for a scope
  outside the list. Without either, an endpoint asks for any scope, as
  before.

  `Scope` is now the type of such a scope name. The container had the word
  for the unit of work of one call, and gives it up for "lifetime":

  - the type `Scope` is `Lifetime`, and its class `ScopeService` is
    `LifetimeProvider`;
  - `container.scope(base)` is `container.lifetime(base)`;
  - `static readonly scoped = true` on a service class is
    `static readonly perLifetime = true`;
  - the `what` of a `DisposedError` is `"lifetime"` where it was `"scope"`.

  A service class with `scoped` changes the name of the flag. Nothing reads
  the old name, so a class that keeps it is a singleton, with no error: it is
  built once, from a context with no caller.

  The Nuxt module takes the code of the server from a file of the app:
  `server` names it, and its default export is the `ServerOptions`. `caller`
  builds the caller of a request to an endpoint, and runs for no other
  request of the app. `challenge`, `authorize`, and `onError` are the options
  of `makeApiary`, which the module had no way to set.

  ```ts
  // server/apiary.ts
  export default {
    challenge: "Bearer",
    caller: (event) => callerOf(event),
  } satisfies ServerOptions;
  ```

- Updated dependencies [[`a3736b6`](https://github.com/zoobzio/open-apiary/commit/a3736b644b11c58155fefdd1ce97486cb6cd57f5), [`088414a`](https://github.com/zoobzio/open-apiary/commit/088414ac98a2fd02bbd8dcd2b052425fac297669), [`a3736b6`](https://github.com/zoobzio/open-apiary/commit/a3736b644b11c58155fefdd1ce97486cb6cd57f5)]:
  - @open-apiary/schema@0.0.6

## 0.0.5

### Patch Changes

- [`c077701`](https://github.com/zoobzio/open-apiary/commit/c077701c8eebd3ba6907cc2e1b09b2c3d2dd4247) Thanks [@zoobzio](https://github.com/zoobzio)! - Every API has a log. `LogContract` is the contract of a service that
  `makeApiary` provides: `StdoutLog` writes each entry as one line of JSON on
  the standard output. An API replaces it with a class under `services/`. A
  handler has the log as `ctx.log`.

  `Service` is an optional base class of a service, with `this.log` and the
  context as `this.ctx`:

  ```ts
  export default class MemoryUsers extends Service implements Users {
    static readonly contract = UsersContract;

    create(input: NewUser): User {
      const user = { id: crypto.randomUUID(), ...input };
      this.log.info("users.created", { id: user.id });
      return user;
    }
  }
  ```

  The class of an error declares the headers of its response. `headers` is a
  validator of each one by its name in lower case, a throw gives them before
  the detail, `respond` sends them, and the OpenAPI document lists them under
  the response:

  ```ts
  export class QuotaExceeded extends apiary.error("quota_exceeded", 429, {
    headers: z.object({ "retry-after": z.string() }),
  }) {}

  throw new QuotaExceeded({ "retry-after": "3600" }, "the quota is spent");
  ```

  The source of an API has an `errors/` directory. A file under it exports
  the error classes of the API by name, each one a class that extends
  `apiary.error(...)`. The build checks every class, lists the codes under
  `errors` of the manifest, and writes `errors.mjs`, which a package exports
  as `./errors`, so a later layer imports an error to throw or to declare
  it. An error class outside the directory still works, with no export.

  The schema has thirteen more error classes: `PaymentRequiredError`,
  `MethodNotAllowedError`, `NotAcceptableError`, `RequestTimeoutError`,
  `PreconditionFailedError`, `ContentTooLargeError`,
  `UnsupportedMediaTypeError`, `RangeNotSatisfiableError`, `LockedError`,
  `FailedDependencyError`, `PreconditionRequiredError`,
  `UnavailableForLegalReasonsError`, and `InsufficientStorageError`.

  The default `onError` writes the error to the log of the API, and no
  longer calls `console.error`.

  Breaking:

  - `UnauthorizedError`, `TooManyRequestsError`, and
    `ServiceUnavailableError` take their headers before the detail:
    `new UnauthorizedError({}, detail)`,
    `new TooManyRequestsError({ "retry-after": "30" }, detail)`.
  - The `Service` interface of the container, the disposal hook of a
    service, is now `Disposal`, since `Service` names the base class. A
    `Container` has a `root`: the resolver of its singletons.

- [`00ae587`](https://github.com/zoobzio/open-apiary/commit/00ae58706432ead2293811255acbda08f250c367) Thanks [@zoobzio](https://github.com/zoobzio)! - A file under `endpoints/` can export several endpoints. The build takes the
  default export and each named export that is an endpoint, and writes one
  route module for each, so the endpoints that share a validator can share a
  file. An export that is no endpoint is left alone. The build still fails
  for a file that exports no endpoint, and for a default export that is not
  one. The endpoints of one file load together: the bundler writes the file
  once, as a chunk that their route modules import.
- Updated dependencies [[`c077701`](https://github.com/zoobzio/open-apiary/commit/c077701c8eebd3ba6907cc2e1b09b2c3d2dd4247)]:
  - @open-apiary/schema@0.0.5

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
  - @open-apiary/schema@0.0.4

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
  - @open-apiary/schema@0.0.3

## 0.0.2

### Patch Changes

- [`6edc65f`](https://github.com/zoobzio/open-apiary/commit/6edc65f1112f3f3172ce11957ccf7e3d1d8fd9dc) Thanks [@zoobzio](https://github.com/zoobzio)! - A preset can be a sub-path of a package, as `@acme/apis/auth`, so one package ships several APIs.

- Updated dependencies []:
  - @open-apiary/schema@0.0.2

## 0.0.1

### Patch Changes

- [`1c5528c`](https://github.com/zoobzio/open-apiary/commit/1c5528c7a85ec0bf059496d49d5b8df0d75a9aa7) Thanks [@zoobzio](https://github.com/zoobzio)! - Services resolve through a container. `apiary.contract<T>(key)` makes the contract of a service, `makeApiary(bundle).register(contract, Class)` registers a class under it, and a handler gets the service with `ctx.resolve(contract)`, which throws `UnregisteredServiceError` when the contract has no class. A class is a singleton, built at the first resolve, or scoped with `static readonly scoped = true`, built once for each call from the context of the call. A service with a `dispose` method is disposed after the handler when it is scoped, and at `apiary.dispose()` when it is a singleton. The new `@open-apiary/container` package holds the container, and `open-apiary` re-exports it.

  `apiary build` takes a `contracts` file in the config and writes it as `contracts.mjs`, for a server to import the contracts from the package. The Nuxt module takes a `services` file whose default export registers the classes on the service.

  `Context` has a `resolve` member, so code that makes a context by hand adds one.

- [`6010118`](https://github.com/zoobzio/open-apiary/commit/601011820891d09179a0a6d2d670894680ce7866) Thanks [@zoobzio](https://github.com/zoobzio)! - The first pass of open-apiary: the `apiary` endpoint builder, the stateless `invoke` runtime that checks the scopes and validates the input and the output of one endpoint, the `apiary build` kit that scans a source directory and writes one module for each route, a manifest, a lazy bundle, and the OpenAPI document, the testing mocks, the h3 integration that serves one endpoint with `defineApiaryRoute` or a bundle with `createApiaryRouter`, and the Nuxt module that reads the manifest and mounts one lazy server route for each endpoint with `/openapi.json` and `/docs`.

- [`c7033b6`](https://github.com/zoobzio/open-apiary/commit/c7033b62771e838b8ae4207bf1250151d1783abf) Thanks [@zoobzio](https://github.com/zoobzio)! - An API takes other APIs in as presets. The `presets` of the kit config lists packages that `apiary build` wrote, and the build adds the endpoints of each one to the routes, the manifest, the bundle, and the OpenAPI document. A route module of a preset endpoint exports the route module of the preset again, so the output holds no copy. An endpoint of the source replaces an endpoint of a preset with the same operation id, or the same method and route. A config with presets can leave out `source`.

  An API ships the classes of its own services. `apiary.services().provide(contract, Class)` makes a set of services, and the `services` of the kit config names the file that exports one by default. The build writes `services.mjs`, the list of the sets of the presets and then its own, and the bundle holds the same list. `makeApiary` provides each class to its container, so a handler resolves a service of a preset as the handlers of the preset do. `container.provide` sets such a default: a later `provide` replaces it, and `register` replaces both. `contracts.mjs` also exports the contracts of the presets, and the manifest lists `services` and `contracts`.

  `register` and `provide` throw `DuplicateServiceError` for a contract whose singleton a resolve built already. The Nuxt module hands the services module of the package to the service.

- Updated dependencies [[`1c5528c`](https://github.com/zoobzio/open-apiary/commit/1c5528c7a85ec0bf059496d49d5b8df0d75a9aa7), [`6010118`](https://github.com/zoobzio/open-apiary/commit/601011820891d09179a0a6d2d670894680ce7866), [`c7033b6`](https://github.com/zoobzio/open-apiary/commit/c7033b62771e838b8ae4207bf1250151d1783abf)]:
  - @open-apiary/schema@0.0.1
