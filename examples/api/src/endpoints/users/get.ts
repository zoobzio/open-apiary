import { apiary } from "open-apiary";
import { z } from "zod";

import { UsersContract } from "../../contracts/users";
import { UserNotFound } from "../../exceptions/users";
import { User } from "../../schemas";

/** Returns one user. A missing user is a 404. */
export default apiary
  .GET("/users/{id}", { path: z.object({ id: z.uuid() }) }, User)
  .handle((ctx, input) => {
    const user = ctx.resolve(UsersContract).find(input.path.id);
    if (user === undefined) {
      throw new UserNotFound(
        { id: input.path.id },
        `no user with id ${input.path.id}`,
      );
    }
    return user;
  })
  .withExceptions(UserNotFound)
  .withScopes("users:read")
  .withTags("users")
  .withSpec({ summary: "Get a user" });
