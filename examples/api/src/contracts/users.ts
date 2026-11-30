import type { Users } from "../types/users";

import { apiary } from "open-apiary";

/** The contract of the user directory. */
export const UsersContract = apiary.contract<Users>("users");
