import { apiary } from "open-apiary";

import { NewUser, User } from "../schemas";
import { audit } from "../services/audit";
import { users } from "../services/users";

/** Makes a user. The status is 201. */
export default apiary
  .POST("/users", { body: NewUser }, User)
  .handle((ctx, input) => {
    const user = users.create(input.body);
    audit.note(ctx.caller, `created ${user.id}`);
    return user;
  })
  .withScopes("users:write")
  .withTags("users")
  .withSpec({ summary: "Create a user" });
