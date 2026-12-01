# Packages

| Package                                 | Directory              | Description                                                                                      |
| --------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------ |
| [`open-apiary`](./open-apiary)          | `packages/open-apiary` | The public package. It exports the authoring API and the runtime.                                |
| [`@open-apiary/schema`](./schema)       | `packages/schema`      | Defines endpoints with `apiary.GET`. The types of a manifest and a bundle.                       |
| [`@open-apiary/container`](./container) | `packages/container`   | Resolves providers by contract: `contract`, `makeContainer`, singleton and per-lifetime classes. |
| [`@open-apiary/core`](./core)           | `packages/core`        | Makes the engine of an API with `makeApiary`. Calls one endpoint with `invoke`.                  |
| [`@open-apiary/kit`](./kit)             | `packages/kit`         | Builds the source into route modules, a manifest, and the OpenAPI document.                      |
| [`@open-apiary/testing`](./testing)     | `packages/testing`     | Makes engines, bundles, and callers for tests: `mockApiary`, `mockBundle`, `mockCaller`.         |

The framework integrations are in [`../integrations`](../integrations).
