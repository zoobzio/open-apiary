---
"open-apiary": patch
"@open-apiary/core": patch
"@open-apiary/testing": patch
"@open-apiary/h3": patch
"@open-apiary/nuxt": patch
---

The core is a service. `makeApiary(bundle, options)` makes an `Apiary` over the bundle that `apiary build` wrote: it lists the endpoints, loads each one at its first call, and runs the calls with `invoke` and `respond`. `authorize` and `document` are options of the service. `@open-apiary/testing` adds `mockApiary`.

Breaking: the h3 integration wraps the service. `createApiaryRouter(apiary, options)` and `defineApiaryRoute(apiary, id, options)` take a service in place of a bundle or an endpoint, and no longer take `authorize` or `document`. `RouteSource` is gone. The Nuxt module makes one service in the `#open-apiary/engine` virtual module, and each route handler is made over it.
