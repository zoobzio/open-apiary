import { apiary, ApiaryError } from "open-apiary";
import { z } from "zod";

import { AuditContract } from "../../contracts/audit";
import { UsersContract } from "../../contracts/users";
import { Problem } from "../../schemas";

/** Removes a user. The status is 204, with no body. */
export default apiary
  .DELETE("/users/{id}", { path: z.object({ id: z.uuid() }) }, z.undefined())
  .handle((ctx, input) => {
    if (!ctx.resolve(UsersContract).remove(input.path.id)) {
      throw new ApiaryError(404, "no such user", {
        error: "not_found",
        message: `no user with id ${input.path.id}`,
      });
    }
    ctx.resolve(AuditContract).note(`removed ${input.path.id}`);
    return undefined;
  })
  .withStatus(204)
  .withErrors({ 404: Problem })
  .withScopes("users:write")
  .withTags("users")
  .withSpec({ summary: "Delete a user" });
