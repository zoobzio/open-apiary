import { apiary, NotFoundException } from "@open-apiary/schema";
import { z } from "zod";

import { User } from "../../schemas";

/** Returns one user. */
export default apiary
  .GET("/users/{id}", { path: z.object({ id: z.uuid() }) }, User)
  .handle((_ctx, input) => ({ id: input.path.id, name: "Ada" }))
  .withExceptions(NotFoundException)
  .withScopes("users:read")
  .withTags("users")
  .withSpec({ summary: "Get a user" });
