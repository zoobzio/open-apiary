# @open-apiary/h3

The h3 integration for open-apiary. It makes one event handler from one
endpoint, and a router from the bundle that `apiary build` produced. The
Nuxt module is built on it.

## Install

```sh
pnpm add @open-apiary/h3 open-apiary h3 @acme/api
```

## A router over a bundle

```ts
import bundle from "@acme/api";
import document from "@acme/api/openapi.json" with { type: "json" };
import { createApiaryRouter } from "@open-apiary/h3";
import { createApp } from "h3";

const app = createApp();
app.use(createApiaryRouter(bundle, { base: "/api", document }));
```

The router has one route for each endpoint of the bundle, under its method
and its path. A route imports its endpoint at its first request, so a server
loads only the routes that it serves. With a `document`, the router also
serves:

- `GET <base>/openapi.json`, the document.
- `GET <base>/docs`, a Scalar page over it.

The router matches the whole path, so it is mounted with no prefix: `base`
is the prefix. A request that no route takes passes to the next handler of
the app.

## A handler over one endpoint

```ts
import getUser from "@acme/api/routes/getUsersById";
import { defineApiaryRoute, toH3Route } from "@open-apiary/h3";

router.get(toH3Route("/users/{id}", "/api"), defineApiaryRoute(getUser));
```

The handler reads the path parameters of the router, the query, the
headers, and the body, and invokes the endpoint. The result becomes the
response, with the status of the endpoint. An `ApiaryError` becomes a
response with its status and body. The source can be a function that loads
the route module, such as `() => import("@acme/api/routes/getUsersById")`.

`toH3Route` turns the route of an endpoint into a route of the h3 router:
`/users/{id}` becomes `/users/:id`.

## Options

| Option      | Default                       | Description                                                                |
| ----------- | ----------------------------- | -------------------------------------------------------------------------- |
| `caller`    | `event.context.apiary.caller` | Builds the caller of a request. It can return a promise.                   |
| `authorize` | every scope of the endpoint   | The authorization function of `invoke`.                                    |
| `base`      | the root                      | The prefix of every route of the router.                                   |
| `document`  | none                          | The OpenAPI document. Without it, the router serves no document or page.   |
| `openapi`   | `/openapi.json`               | The path of the document under `base`. `false` serves no document or page. |
| `docs`      | `/docs`                       | The path of the Scalar page under `base`. `false` serves no page.          |

`defineApiaryRoute` takes `caller` and `authorize`. `createApiaryRouter`
takes all of them.

## The caller

The `caller` option builds the caller from the request:

```ts
createApiaryRouter(bundle, {
  base: "/api",
  caller: (event) => {
    const token = getHeader(event, "authorization");
    return { scopes: scopesOf(token), subject: subjectOf(token) };
  },
});
```

Without the option, the handler reads `event.context.apiary.caller`, which a
middleware sets. Without either, the caller has no scopes, and an endpoint
with scopes answers 403.
