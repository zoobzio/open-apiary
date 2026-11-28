# @open-apiary/h3

The h3 integration for open-apiary. It makes one event handler from a bundle
that `apiary build` produced. The handler works in a standalone h3 app and in
a Nitro or Nuxt server.

## Install

```sh
pnpm add @open-apiary/h3 open-apiary h3 @acme/api
```

## Setup

```ts
import bundle from "@acme/api";
import { defineApiaryHandler } from "@open-apiary/h3";
import { createApp } from "h3";

const app = createApp();
app.use("/api", defineApiaryHandler(bundle, { base: "/api" }));
```

The handler makes the service over the bundle and starts it at the first
call. It serves:

- `GET <base>/openapi.json`, the document of the bundle.
- `GET <base>/docs`, a Scalar page over it.
- Every other request under `base`, as a call of the endpoint that the method
  and the path match. It reads the path parameters, the query, the headers,
  and the body, and invokes the endpoint. No match is a 404. An `ApiaryError`
  becomes a response with its status and body.

In a Nitro or Nuxt server the handler is a catch-all route:

```ts
// server/routes/api/[...].ts
import bundle from "@acme/api";
import { defineApiaryHandler } from "@open-apiary/h3";

export default defineApiaryHandler(bundle, { base: "/api" });
```

## Options

| Option      | Default                       | Description                                                                |
| ----------- | ----------------------------- | -------------------------------------------------------------------------- |
| `base`      | the root                      | The path that the handler is mounted at. The handler removes it to match.  |
| `caller`    | `event.context.apiary.caller` | Builds the caller of a request. It can return a promise.                   |
| `authorize` | every scope of the endpoint   | The authorization function of `makeApiary`.                                |
| `openapi`   | `/openapi.json`               | The path of the document under `base`. `false` serves no document or page. |
| `docs`      | `/docs`                       | The path of the Scalar page under `base`. `false` serves no page.          |

## The caller

The `caller` option builds the caller from the request:

```ts
defineApiaryHandler(bundle, {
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

## The service

`handler.api` is the service that the handler runs. Use it to stop the
service at shutdown, to subscribe to events, or to invoke an endpoint with no
request:

```ts
const handler = defineApiaryHandler(bundle, { base: "/api" });

handler.api.on("invoke:end", ({ id, status, duration }) => {
  /* ... */
});

await handler.api.start(); // optional: start before the first call
await handler.api.stop(); // at shutdown
```
