# @open-apiary/example-h3

A runnable h3 server that hosts [`@open-apiary/example-api`](../api). The
API package is the whole of the API. This package only hosts it: it makes a
service over the bundle, a router over the service, and says who the caller
of a request is.

## Layout

```
src/app.ts      the service, the h3 app with its router, and a 404 for the rest
src/auth.ts     the caller of a request, from its bearer token
src/server.ts   the Node server over the app
```

## Run

```sh
pnpm build                                      # at the root: builds the API package
pnpm --filter @open-apiary/example-h3 start     # http://localhost:3000/api
```

`PORT` sets the port. `pnpm dev` restarts the server when a file changes.
The server runs the TypeScript files with Node, with no build of its own.

## Try

The example knows three tokens: `reader-token` has `users:read`,
`writer-token` has `users:read` and `users:write`, and `auditor-token` has
`audit:read`.

```sh
curl localhost:3000/api/health

curl localhost:3000/api/users                    # 401: no token

curl localhost:3000/api/me \
  -H 'authorization: Bearer auditor-token'       # 200: any caller

curl localhost:3000/api/users \
  -H 'authorization: Bearer auditor-token'       # 403: no users:read

curl -X POST localhost:3000/api/users \
  -H 'authorization: Bearer writer-token' \
  -H 'content-type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com"}'  # 201

curl localhost:3000/api/users \
  -H 'authorization: Bearer reader-token'        # 200

curl localhost:3000/api/audit \
  -H 'authorization: Bearer auditor-token'       # 200: what the calls noted
```

`http://localhost:3000/api/docs` is a Scalar page over the document, and
`http://localhost:3000/api/openapi.json` is the document.

## How it works

```ts
import bundle from "@open-apiary/example-api";
import document from "@open-apiary/example-api/openapi.json" with { type: "json" };
import { createApiaryRouter } from "@open-apiary/h3";
import { makeApiary } from "open-apiary";

const apiary = makeApiary(bundle, { document });

app.use(createApiaryRouter(apiary, { base: "/api", caller: callerOf }));
```

The bundle has the data of each endpoint and a function that imports its
route module. The service holds them. The router registers one route for
each endpoint, and the service imports a module at the first request to its
route.

The server registers no service. The API package holds a class for each of
its contracts, under its `services/`, and the bundle carries them with the
clock of the preset. The router checks, as it is made, that a class fills
every contract, so a contract that no layer fills stops the server at
startup.
