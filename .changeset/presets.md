---
"open-apiary": patch
"@open-apiary/container": patch
"@open-apiary/schema": patch
"@open-apiary/core": patch
"@open-apiary/kit": patch
"@open-apiary/nuxt": patch
---

An API takes other APIs in as presets. The `presets` of the kit config lists packages that `apiary build` wrote, and the build adds the endpoints of each one to the routes, the manifest, the bundle, and the OpenAPI document. A route module of a preset endpoint exports the route module of the preset again, so the output holds no copy. An endpoint of the source replaces an endpoint of a preset with the same operation id, or the same method and route. A config with presets can leave out `source`.

An API ships the classes of its own services. `apiary.services().provide(contract, Class)` makes a set of services, and the `services` of the kit config names the file that exports one by default. The build writes `services.mjs`, the list of the sets of the presets and then its own, and the bundle holds the same list. `makeApiary` provides each class to its container, so a handler resolves a service of a preset as the handlers of the preset do. `container.provide` sets such a default: a later `provide` replaces it, and `register` replaces both. `contracts.mjs` also exports the contracts of the presets, and the manifest lists `services` and `contracts`.

`register` and `provide` throw `DuplicateServiceError` for a contract whose singleton a resolve built already. The Nuxt module hands the services module of the package to the service.
