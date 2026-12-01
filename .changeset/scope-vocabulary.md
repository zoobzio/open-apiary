---
"@open-apiary/container": patch
"@open-apiary/schema": patch
"@open-apiary/core": patch
"@open-apiary/kit": patch
"@open-apiary/nuxt": patch
"open-apiary": patch
---

An API declares its scopes once, and `withScopes` takes no other:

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
