import { apiary } from "open-apiary";

import { AuditContract } from "../../contracts/audit";
import { UsersContract } from "../../contracts/users";
import { NewUser, User } from "../../schemas";

/** Makes a user. The status is 201. */
export default apiary
  .POST("/users", { body: NewUser }, User)
  .handle((ctx, input) => {
    const user = ctx.resolve(UsersContract).create(input.body);
    ctx.resolve(AuditContract).note(`created ${user.id}`);
    return user;
  })
  .withScopes("users:write")
  .withTags("users")
  .withSpec({ summary: "Create a user" });
