# @open-apiary/container

The service container. A contract names a service, a server registers a
class under it, and a handler resolves it. The package knows nothing of
endpoints or HTTP: [`@open-apiary/core`](../core) holds one container in each
`Apiary` service and opens one scope for each call. The public
[`open-apiary`](../open-apiary) package re-exports it.

## A contract

A contract is a typed token. Its type parameter is the interface of the
service, and its key names the service in the container.

```ts
import { apiary } from "open-apiary";

export interface Users {
  find(id: string): User | undefined;
}
export const Users = apiary.contract<Users>("users");
```

The key is the identity. Two contracts with one key name one service, so a
package that loads twice still shares it.

## A service

A service is a class that satisfies the interface of its contract. The
static `scoped` is the switch of its lifetime.

```ts
import type { Context, Resolver } from "open-apiary";

/** A singleton: built at the first resolve, and kept. */
class MemoryUsers implements Users {
  constructor(ctx: Resolver) {}
  find(id: string) { … }
}

/** Scoped: built once for each call, from the context of the call. */
class RequestAudit implements Audit {
  static readonly scoped = true;
  constructor(ctx: Context) { … }
  async dispose() { … }
}
```

| `scoped`          | Built                              | The constructor takes                                    | `dispose` runs      |
| ----------------- | ---------------------------------- | -------------------------------------------------------- | ------------------- |
| absent or `false` | Once, at the first resolve         | A resolver of singletons                                 | At `apiary.dispose` |
| `true`            | Once in each call that resolves it | The context of the call: `caller`, `endpoint`, `resolve` | After the handler   |

A constructor is synchronous. A service that needs another resolves it from
the argument of its constructor. A singleton cannot resolve a scoped
service: it would hold the service of one request for every later one.

`dispose` is optional. The container awaits it, the last service built
first, so a service is disposed before the services that it resolved in its
constructor. Every service is disposed even when one fails.

## Register and resolve

```ts
const apiary = makeApiary(bundle)
  .register(Users, MemoryUsers)
  .register(Audit, RequestAudit);
```

```ts
export default apiary
  .GET("/users/{id}", { path: Id }, User)
  .handle((ctx, input) => ctx.resolve(Users).find(input.path.id));
```

`register` rejects a class that does not satisfy the interface of the
contract, at compile time. `resolve` returns the service, typed by the
contract, or throws.

`provide` sets the default class of a contract. An API ships the classes of
its own services this way, through the bundle. A later `provide` replaces
an earlier one, and a `register` replaces both.

| Error                      | Thrown when                                              |
| -------------------------- | -------------------------------------------------------- |
| `UnregisteredServiceError` | `resolve` finds no class under the contract.             |
| `DuplicateServiceError`    | `register` finds a registered class, or a built service. |
| `CircularServiceError`     | A service needs itself to be built. `path` is the cycle. |
| `CaptiveServiceError`      | A singleton resolves a scoped service.                   |
| `DisposedError`            | `resolve` or `register` runs after a dispose.            |

None is an `ApiaryError`, so `respond` lets each one reach the framework,
which answers 500.

## The container alone

```ts
import { contract, makeContainer } from "@open-apiary/container";

const container = makeContainer<Ctx>().register(Users, MemoryUsers);

const scope = container.scope({ name: "job-1" });
scope.context.resolve(Users);
await scope.dispose();
await container.dispose();
```

`makeContainer<C>()` takes the type of the context of a scope. `scope(base)`
takes the context less its `resolve`, and the scope adds it.

## Source

| File           | Holds                                                                     |
| -------------- | ------------------------------------------------------------------------- |
| `factory.ts`   | `makeContainer`, which builds a `ContainerService`.                       |
| `container.ts` | `ContainerService`: the registry, the singletons, and their disposal.     |
| `scope.ts`     | `ScopeService`: the scoped services of one unit of work, and its context. |
| `utils.ts`     | The plain functions under them: `disposable`, `release`, `build`.         |
| `contract.ts`  | `contract`.                                                               |
| `error.ts`     | The errors.                                                               |
| `types.ts`     | The interfaces.                                                           |
