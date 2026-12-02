# @open-apiary/h3

The h3 integration for open-apiary. It wraps the engine that `makeApiary`
makes: one event handler for one endpoint of it, and a router for all of
them. The Nuxt module is built on it.

## Install

```sh
pnpm add @open-apiary/h3 open-apiary h3 @acme/api
```

## A router over an engine

```ts
import bundle from "@acme/api";
import document from "@acme/api/openapi.json" with { type: "json" };
import { createApiaryRouter } from "@open-apiary/h3";
import { createApp } from "h3";
import { makeApiary } from "open-apiary";

const apiary = makeApiary(bundle, { document });

const app = createApp();
app.use(createApiaryRouter(apiary, { base: "/api" }));
```

The router has one route for each endpoint of the engine, under its method
and its path. The engine imports an endpoint at its first request, so a
server loads only the routes that it serves. When the engine holds a
document, the router also serves:

- `GET <base>/openapi.json`, the document.
- `GET <base>/docs`, a Scalar page over it.

The router matches the whole path, so it is mounted with no prefix: `base`
is the prefix. A request that no route takes passes to the next handler of
the app.

## A handler over one endpoint

```ts
import { defineApiaryRoute, toH3Route } from "@open-apiary/h3";

router.get(
  toH3Route("/users/{id}", "/api"),
  defineApiaryRoute(apiary, "getUsersById"),
);
```

The handler reads the path parameters of the router, the query, the
headers, and the body, and hands them to the engine with the caller of the
request. A `multipart/form-data` or `application/x-www-form-urlencoded`
body is the `form` of an endpoint that takes one, with each file as a
`File`. h3 reads the whole form into memory, so the server in front of it
sets the limit of the size of a body. What the engine answers becomes the response: the status and the
body of the endpoint, or the problem details object of an exception, as
`application/problem+json`. An error that the endpoint does not declare is
a 500, which the engine hands to its `onError`: no error of an endpoint
reaches h3. An id that the engine lacks throws when the handler is made.

`toH3Route` turns the route of an endpoint into a route of the h3 router:
`/users/{id}` becomes `/users/:id`.

## Options

| Option    | Default                       | Description                                                                |
| --------- | ----------------------------- | -------------------------------------------------------------------------- |
| `caller`  | `event.context.apiary.caller` | Builds the caller of a request. It can return a promise.                   |
| `base`    | the root                      | The prefix of every route of the router.                                   |
| `openapi` | `/openapi.json`               | The path of the document under `base`. `false` serves no document or page. |
| `docs`    | `/docs`                       | The path of the Scalar page under `base`. `false` serves no page.          |

`defineApiaryRoute` takes `caller`. `createApiaryRouter` takes all of them.
The authorization function and the document are options of `makeApiary`: an
engine with no document serves no document and no page.

## The caller

The `caller` option builds the caller from the request:

```ts
createApiaryRouter(apiary, {
  base: "/api",
  caller: (event) => {
    const token = getHeader(event, "authorization");
    if (token === undefined) {
      return undefined;
    }
    return { scopes: scopesOf(token), subject: subjectOf(token) };
  },
});
```

Without the option, the handler reads `event.context.apiary.caller`, which a
middleware sets. Without either, or when the option returns `undefined`,
the request has no caller, and an endpoint that requires one answers 401.
A caller without the scopes of an endpoint gets a 403.
