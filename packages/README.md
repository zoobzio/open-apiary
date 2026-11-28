# Packages

| Package                             | Directory              | Description                                                                 |
| ----------------------------------- | ---------------------- | --------------------------------------------------------------------------- |
| [`open-apiary`](./open-apiary)      | `packages/open-apiary` | The public package. It exports the authoring API and the runtime.           |
| [`@open-apiary/schema`](./schema)   | `packages/schema`      | Defines endpoints with `apiary.GET`. The types of a manifest and a bundle.  |
| [`@open-apiary/core`](./core)       | `packages/core`        | Calls one endpoint with `invoke`: scopes, input, handler, output.           |
| [`@open-apiary/kit`](./kit)         | `packages/kit`         | Builds the source into route modules, a manifest, and the OpenAPI document. |
| [`@open-apiary/testing`](./testing) | `packages/testing`     | Makes bundles and callers for tests with `mockBundle` and `mockCaller`.     |

The framework integrations are in [`../integrations`](../integrations).
