import type { User } from "../schemas";

/** The user directory. The API says what it needs of one. */
export interface Users {
  list(): User[];
  find(id: string): User | undefined;
  create(input: { name: string; email: string }): User;
  remove(id: string): boolean;
}
