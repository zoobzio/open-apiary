# @open-apiary/testing

Mocks for tests of an API package or of an integration.

## Install

```sh
pnpm add -D @open-apiary/testing
```

## Usage

```ts
import { mockApiary, mockBundle, mockCaller } from "@open-apiary/testing";
import { invoke } from "open-apiary";

const { body } = await invoke(health, {}, mockCaller(["system:read"]));

const apiary = mockApiary({ getHealth: health });
const answer = await apiary.respond("getHealth", {}, mockCaller());

const bundle = mockBundle({ getHealth: health });
const { default: endpoint } = await bundle.endpoints.getHealth.load();
```

- `mockCaller(scopes, rest)` makes a caller.
- `mockBundle(endpoints)` makes a bundle by hand, as `apiary build` would
  write it as the default export of a package: the data of each endpoint and
  a `load` that resolves to it.
- `mockApiary(endpoints, options)` makes an engine over such a bundle:
  `makeApiary(mockBundle(endpoints), options)`. An integration takes it with
  no build.

A test of one endpoint needs neither a bundle nor a server: `invoke` takes
the endpoint.
