---
"@open-apiary/container": patch
"@open-apiary/schema": patch
"@open-apiary/core": patch
"@open-apiary/kit": patch
"@open-apiary/nuxt": patch
"open-apiary": patch
---

A class that fills a contract is now a provider, in every name. The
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
