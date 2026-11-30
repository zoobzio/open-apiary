import type { Audit, Users } from "@open-apiary/example-api/contracts";
import type { Context } from "open-apiary";

/** A user, as the directory of the API holds it. */
type User = ReturnType<Users["create"]>;

/**
 * The user directory, in memory. A singleton: the service builds it at the
 * first request that resolves it, and every later request gets the same one,
 * so a user that one route makes, another route finds.
 */
export class MemoryUsers implements Users {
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
    return user;
  }

  remove(id: string): boolean {
    return this.users.delete(id);
  }
}

/** The audit trail of the server: what every request noted. */
export const trail: string[] = [];

/**
 * The audit trail of one request. Scoped: each request that resolves it
 * builds its own, from the context of the call, so it knows the caller. It
 * holds its notes until the handler ends, and `dispose` writes them to the
 * trail of the server.
 */
export class RequestAudit implements Audit {
  static readonly scoped = true;

  private readonly notes: string[] = [];
  private readonly ctx: Context;

  constructor(ctx: Context) {
    this.ctx = ctx;
  }

  note(action: string): void {
    const subject = String(this.ctx.caller.subject ?? "anonymous");
    this.notes.push(`${subject}: ${action}`);
  }

  dispose(): void {
    trail.push(...this.notes);
  }
}
