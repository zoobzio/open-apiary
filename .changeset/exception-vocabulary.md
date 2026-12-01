---
"@open-apiary/schema": patch
"@open-apiary/core": patch
"@open-apiary/kit": patch
"@open-apiary/h3": patch
"@open-apiary/nuxt": patch
"open-apiary": patch
---

What an endpoint declares and answers with is now an exception, in every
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
