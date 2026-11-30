# @open-apiary/example-preset

A preset: an API package that another API takes in by name. It is built as
any API package is. What makes it complete on its own is that it ships the
class of the one service that it needs.

## Layout

```
apiary.config.ts  the kit config: the source, the contracts file, the services file
src/contracts.ts  the contract of the clock
src/services.ts   the class of the clock, and the set of services of the preset
src/time.ts       GET /time
```

`src/services.ts` exports `apiary.services().provide(Clock, SystemClock)` by
default. The build writes it as `services.mjs` and holds it in the bundle,
so `makeApiary` provides the class to its container.

## Use

[`@open-apiary/example-api`](../api) depends on the package and lists it in
its config:

```ts
export default defineConfig({
  source: "./src",
  presets: ["@open-apiary/example-preset"],
});
```

Its build then serves `GET /time`, exports `Clock` from its own contracts
module, and carries `SystemClock` in its bundle. A handler of that API
resolves the clock with `ctx.resolve(Clock)`. A server replaces the class
with `apiary.register(Clock, OtherClock)`.

`open-apiary` and `zod` are peer dependencies, so the preset and the API
that takes it run one copy of each.
