# @open-apiary/container

The provider container. A contract names a provider, a class fills it, and a
handler resolves it. The package knows nothing of
endpoints or HTTP: [`@open-apiary/core`](../core) holds one container in each
`Apiary` engine and opens one lifetime for each call. The public
[`open-apiary`](../open-apiary) package re-exports it.

## A contract

A contract is a typed token. Its type parameter is the interface of the
provider, and its key names the provider in the container.

```ts
import { apiary } from "open-apiary";

export interface Users {
  find(id: string): User | undefined;
}
export const UsersContract = apiary.contract<Users>("users");
```

In an API, the interface is a file under `types/` and the contract a file
under `contracts/`.

The key is the identity. Two contracts with one key name one provider, so a
package that loads twice still shares it.

## A provider

A provider is a class that satisfies the interface of its contract. The
static `perLifetime` is the switch of how long it lives. In an API, a class is the
default export of a file under `providers/`, and its static `contract` names
the contract that it fills, so the build provides it and no code registers
it.

```ts
import type { Context, Resolver } from "open-apiary";

/** A singleton: built at the first resolve, and kept. */
class MemoryUsers implements Users {
  static readonly contract = UsersContract;
  constructor(ctx: Resolver) {}
  find(id: string) { … }
}

/** Per lifetime: built once for each call, from the context of the call. */
class RequestAudit implements Audit {
  static readonly contract = AuditContract;
  static readonly perLifetime = true;
  constructor(ctx: Context) { … }
  async dispose() { … }
}
```

| `perLifetime`     | Built                              | The constructor takes                                    | `dispose` runs      |
| ----------------- | ---------------------------------- | -------------------------------------------------------- | ------------------- |
| absent or `false` | Once, at the first resolve         | A resolver of singletons                                 | At `apiary.dispose` |
| `true`            | Once in each call that resolves it | The context of the call: `caller`, `endpoint`, `resolve` | After the handler   |

A constructor is synchronous. A provider that needs another resolves it from
the argument of its constructor. A singleton cannot resolve a perLifetime
provider: it would hold the provider of one request for every later one.

`dispose` is optional, and `Disposal` is the interface of a class with
one. The container awaits it, the last provider built
first, so a provider is disposed before the providers that it resolved in its
constructor. Every provider is disposed even when one fails.

## Register and resolve

```ts
export default apiary
  .GET("/users/{id}", { path: Id }, User)
  .handle((ctx, input) => ctx.resolve(UsersContract).find(input.path.id));
```

```ts
// A test puts a fake where the provider was.
const apiary = makeApiary(bundle).register(UsersContract, FakeUsers);
```

`register` rejects a class that does not satisfy the interface of the
contract, at compile time. `resolve` returns the provider, typed by the
contract, or throws.

`provide` sets the class of a contract. `makeApiary` provides the classes
of the bundle this way: those of the presets, then those of the API. A
later `provide` replaces an earlier one, and a `register` replaces both.

| Error                       | Thrown when                                               |
| --------------------------- | --------------------------------------------------------- |
| `UnregisteredProviderError` | `resolve` finds no class under the contract.              |
| `DuplicateProviderError`    | `register` finds a registered class, or a built provider. |
| `CircularProviderError`     | A provider needs itself to be built. `path` is the cycle. |
| `CaptiveProviderError`      | A singleton resolves a per-lifetime provider.             |
| `DisposedError`             | `resolve` or `register` runs after a dispose.             |

None is an `ApiaryException`, so `respond` answers each one with a 500 and
hands it to `onError`.

## The container alone

```ts
import { contract, makeContainer } from "@open-apiary/container";

const container = makeContainer<Ctx>().register(UsersContract, MemoryUsers);

const lifetime = container.lifetime({ name: "job-1" });
lifetime.context.resolve(UsersContract);
await lifetime.dispose();
await container.dispose();
```

`makeContainer<C>()` takes the type of the context of a lifetime. `lifetime(base)`
takes the context less its `resolve`, and the lifetime adds it.

## Source

| File           | Holds                                                                                |
| -------------- | ------------------------------------------------------------------------------------ |
| `factory.ts`   | `makeContainer`, which builds a `ContainerProvider`.                                 |
| `container.ts` | `ContainerProvider`: the registry, the singletons, and their disposal.               |
| `lifetime.ts`  | `LifetimeProvider`: the per-lifetime providers of one unit of work, and its context. |
| `utils.ts`     | The plain functions under them: `disposable`, `release`, `build`.                    |
| `contract.ts`  | `contract`.                                                                          |
| `error.ts`     | The errors.                                                                          |
| `types.ts`     | The interfaces.                                                                      |
