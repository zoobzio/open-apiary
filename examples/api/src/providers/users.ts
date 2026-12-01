import type { User } from "../schemas";
import type { Users } from "../types/users";

import { Provider } from "open-apiary";

import { UsersContract } from "../contracts/users";

/**
 * The user directory, in memory. A singleton: the engine builds it at the
 * first call that resolves it, and every later call gets the same one, so a
 * user that one route makes, another route finds. It extends `Provider`, so
 * it writes to the log of the API with no resolve of its own.
 */
export default class MemoryUsers extends Provider implements Users {
  static readonly contract = UsersContract;

  private readonly users = new Map<string, User>();

  list(): User[] {
    return [...this.users.values()];
  }

  find(id: string): User | undefined {
    return this.users.get(id);
  }

  create(input: { name: string; email: string }): User {
    const user: User = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    this.log.debug("users.created", { id: user.id });
    return user;
  }

  remove(id: string): boolean {
    return this.users.delete(id);
  }
}
