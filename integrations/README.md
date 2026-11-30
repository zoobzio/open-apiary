# Integrations

The packages in this folder connect open-apiary to host frameworks. The runtime of each integration uses the public [`open-apiary`](../packages/open-apiary) package.

| Integration                   | Directory           | Description                                                                  |
| ----------------------------- | ------------------- | ---------------------------------------------------------------------------- |
| [`@open-apiary/h3`](./h3)     | `integrations/h3`   | Makes a handler for one endpoint of a service, and a router for all of them. |
| [`@open-apiary/nuxt`](./nuxt) | `integrations/nuxt` | Mounts a package under a base path: one server route for each endpoint.      |
