---
"@open-apiary/container": patch
"@open-apiary/schema": patch
"@open-apiary/core": patch
"@open-apiary/kit": patch
"open-apiary": patch
---

Every API has a log. `LogContract` is the contract of a service that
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
