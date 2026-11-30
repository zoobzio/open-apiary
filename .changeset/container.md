---
"open-apiary": patch
"@open-apiary/container": patch
"@open-apiary/schema": patch
"@open-apiary/core": patch
"@open-apiary/kit": patch
"@open-apiary/nuxt": patch
---

Services resolve through a container. `apiary.contract<T>(key)` makes the contract of a service, `makeApiary(bundle).register(contract, Class)` registers a class under it, and a handler gets the service with `ctx.resolve(contract)`, which throws `UnregisteredServiceError` when the contract has no class. A class is a singleton, built at the first resolve, or scoped with `static readonly scoped = true`, built once for each call from the context of the call. A service with a `dispose` method is disposed after the handler when it is scoped, and at `apiary.dispose()` when it is a singleton. The new `@open-apiary/container` package holds the container, and `open-apiary` re-exports it.

`apiary build` takes a `contracts` file in the config and writes it as `contracts.mjs`, for a server to import the contracts from the package. The Nuxt module takes a `services` file whose default export registers the classes on the service.

`Context` has a `resolve` member, so code that makes a context by hand adds one.
