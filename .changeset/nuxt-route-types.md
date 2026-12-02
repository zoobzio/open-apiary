---
"@open-apiary/nuxt": patch
---

The module types each route of the API for Nitro, from the types that the
package ships beside its document. `$fetch` and `useFetch` know what a
route answers, with no client and no import:

```ts
const user = await $fetch("/api/users/123"); // the `User` of the document
```

The type is the JSON body of the response with the status of the endpoint,
and `undefined` for an endpoint with no body. A package of an earlier
build, with no `openapi.d.ts`, mounts as before, and its routes have no
type.
