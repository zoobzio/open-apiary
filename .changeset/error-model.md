---
"open-apiary": patch
"@open-apiary/core": patch
"@open-apiary/container": patch
"@open-apiary/kit": patch
"@open-apiary/schema": patch
"@open-apiary/testing": patch
"@open-apiary/h3": patch
"@open-apiary/nuxt": patch
---

An endpoint answers with the errors that it declares, as RFC 9457 problem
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
