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

The source of an API has a fixed layout, and the config names no file.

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
