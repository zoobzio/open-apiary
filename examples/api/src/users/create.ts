import { apiary } from "open-apiary";

import { Audit, Users } from "../contracts";
import { NewUser, User } from "../schemas";

/** Makes a user. The status is 201. */
export default apiary
  .POST("/users", { body: NewUser }, User)
  .handle((ctx, input) => {
    const user = ctx.resolve(Users).create(input.body);
    ctx.resolve(Audit).note(`created ${user.id}`);
    return user;
  })
  .withScopes("users:write")
  .withTags("users")
  .withSpec({ summary: "Create a user" });
