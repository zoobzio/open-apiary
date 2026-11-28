# Integrations

The packages in this folder connect open-apiary to host frameworks. The runtime of each integration uses the public [`open-apiary`](../packages/open-apiary) package.

| Integration                   | Directory           | Description                                                                   |
| ----------------------------- | ------------------- | ----------------------------------------------------------------------------- |
| [`@open-apiary/h3`](./h3)     | `integrations/h3`   | Makes one h3 event handler from a bundle, for h3, Nitro, or Nuxt.             |
| [`@open-apiary/nuxt`](./nuxt) | `integrations/nuxt` | Mounts a bundle under a base path, with the OpenAPI document and Scalar docs. |
