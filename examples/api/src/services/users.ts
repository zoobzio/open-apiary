import type { User } from "../schemas";

import { clock } from "./clock";

/** The user directory, in memory. */
class Users {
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
      createdAt: clock.now().toISOString(),
    };
    this.users.set(user.id, user);
    return user;
  }

  remove(id: string): boolean {
    return this.users.delete(id);
  }
}

/**
 * The one directory of the run. Four route modules import it. The build
 * writes this module once, in a chunk that they share, so they all hold the
 * same instance: a user that one route makes, another route finds.
 */
export const users = new Users();
