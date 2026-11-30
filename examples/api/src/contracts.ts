import type { User } from "./schemas";

import { apiary } from "open-apiary";

/**
 * The user directory. The API says what it needs of one, and the server
 * registers the class that does it: in memory, or over a database.
 */
export interface Users {
  list(): User[];
  find(id: string): User | undefined;
  create(input: { name: string; email: string }): User;
  remove(id: string): boolean;
}
export const Users = apiary.contract<Users>("users");

/**
 * The audit trail of one call. It knows the caller, so a handler notes only
 * the action.
 */
export interface Audit {
  note(action: string): void;
}
export const Audit = apiary.contract<Audit>("audit");
