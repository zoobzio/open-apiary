import type { Caller } from "@open-apiary/schema";

import { apiary } from "@open-apiary/schema";
import { z } from "zod";

/* The validators of the endpoints. */
export const User = z.object({ id: z.string(), name: z.string() });
export const Id = z.object({ id: z.string() });

/* The exception of `getUser`, with one extension. */
export class UserNotFound extends apiary.exception("user_not_found", 404, {
  extensions: z.object({ id: z.string() }),
}) {}

/* An endpoint with a path parameter, a scope, a tag, and an exception. */
export const getUser = apiary
  .GET("/users/{id}", { path: Id }, User)
  .handle((_ctx, input) => {
    if (input.path.id === "missing") {
      throw new UserNotFound({ id: input.path.id }, "no such user");
    }
    return { id: input.path.id, name: `user-${input.path.id}` };
  })
  .withScopes("users:read")
  .withTags("users")
  .withExceptions(UserNotFound);

/* An endpoint with no scopes, which reports its context. */
export const whoami = apiary
  .GET(
    "/whoami",
    {},
    z.object({
      scopes: z.array(z.string()),
      id: z.string(),
      route: z.string(),
    }),
  )
  .handle((ctx) => ({
    scopes: [...(ctx.caller?.scopes ?? [])],
    id: ctx.endpoint.id,
    route: ctx.endpoint.route,
  }));

/* An endpoint with a body, a query, a header, a custom status, and two scopes. */
export const createUser = apiary
  .POST(
    "/users",
    {
      body: z.object({ name: z.string() }),
      query: z.object({ limit: z.coerce.number().int().default(10) }),
      headers: z.object({ "x-trace": z.string().optional() }),
    },
    User,
  )
  .handle((_ctx, input) => ({
    id: `new-${input.query.limit}-${input.headers["x-trace"] ?? "none"}`,
    name: input.body.name,
  }))
  .withStatus(202)
  .withScopes("users:write", "users:read");

/* A caller with the scope of `getUser`. */
export const caller: Caller = { scopes: ["users:read"] };

/* A caller with no scopes. It is a caller: a request with none is `undefined`. */
export const anonymous: Caller = { scopes: [] };
