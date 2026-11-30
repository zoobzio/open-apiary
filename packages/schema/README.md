# @open-apiary/schema

The authoring API: the endpoint builder, the error, the operation id, and
the types of a manifest and a bundle. The package has no runtime of its own. The
public [`open-apiary`](../open-apiary) package re-exports it.

## Install

```sh
pnpm add open-apiary zod
```

## Endpoints

`apiary` has one function for each method: `GET`, `POST`, `PUT`, `PATCH`,
and `DELETE`. Each takes the route, the validators of the input, and the
validator of the output. The route is an OpenAPI path. A `path` validator
has one member for each parameter of the route. `GET` and `DELETE` take no
`body`.

```ts
import { apiary, ApiaryError } from "open-apiary";
import { z } from "zod";

export default apiary
  .POST("/users", { body: NewUser }, User)
  .handle(async (_ctx, input) => users.create(input.body))
  .withStatus(201)
  .withErrors({ 409: Problem })
  .withScopes("users:write")
  .withTags("users")
  .withSpec({ summary: "Create a user" });
```

- `handle` sets the handler. It receives the context and the parsed input.
  The context has the `caller`, the `endpoint`, and `resolve`, which
  returns the service of a contract. `apiary.contract<T>(key)` makes a
  contract, and the server registers a class under it. The handler gets
  everything else by import. It returns a value that the output validator
  accepts. The types follow the validators.
- `withScopes` sets the scopes a caller needs. The core checks them. The
  kit lists them under `security`.
- `withStatus` sets the success status. The default is 200, and 201 for
  `POST`.
- `withErrors` declares the error bodies by status, for the document. A
  handler throws `new ApiaryError(status, message, body)`.
- `withTags` and `withSpec` extend the OpenAPI operation. `withSpec` merges
  over what the kit infers. `operationId` replaces the derived id.

Each method returns a new endpoint. The definition is under the
`DEFINITION` symbol. `isEndpoint` tests for it.

## Operation ids

`identify(method, route)` derives the operation id of an endpoint:
`GET /users/{id}` is `getUsersById`. `operationId(definition)` returns the
`operationId` of `withSpec` when the endpoint sets one, else the derived id.
The kit names the route module of an endpoint with it, and the core reports
it as `ctx.endpoint.id`.

## Types

- `Manifest` is what `apiary build` writes as `manifest.json`: the data of
  each endpoint, with no validator and no handler.
- `Bundle` is the default export of a built package: each endpoint by
  operation id, as its manifest entry and a `load` that imports its route
  module.
- `RouteModule` is a route module. Its default export is the endpoint.
