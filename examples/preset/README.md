# @open-apiary/example-preset

A preset: an API package that another API takes in by name. It is built as
any API package is, from the same layout. It is complete on its own, since
it ships the class of the one provider that it needs.

## Layout

```
apiary.config.ts          the OpenAPI info
src/types/clock.ts        the interface of the clock
src/contracts/clock.ts    ClockContract
src/providers/clock.ts     SystemClock, the class that fills the contract
src/endpoints/time.ts     GET /time
```

`src/providers/clock.ts` exports the class by default, with
`static readonly contract = ClockContract`. The build finds it there,
writes it to `providers.mjs`, and holds it in the bundle, so `makeApiary`
provides the class to its container.

## Use

[`@open-apiary/example-api`](../api) depends on the package and lists it in
its config:

```ts
export default defineConfig({
  presets: ["@open-apiary/example-preset"],
});
```

Its build then serves `GET /time`, exports `ClockContract` from its own
contracts module and `Clock` from its own types module, and carries
`SystemClock` in its bundle. A handler of that API resolves the clock with
`ctx.resolve(ClockContract)`. To replace the class, that API puts one of
its own under `providers/`, with the same static `contract`.

`open-apiary` and `zod` are peer dependencies, so the preset and the API
that takes it run one copy of each.
