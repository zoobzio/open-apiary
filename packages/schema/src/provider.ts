import type { Resolver } from "@open-apiary/container";
import type { Log } from "./types";

import { contract } from "@open-apiary/container";

/**
 * The contract of the log of an API: where its providers write what
 * happens. Every API has a class under it. `makeApiary` provides one that
 * writes each entry to the standard output, and an API fills the contract
 * with its own class to write elsewhere.
 *
 * The provider is a singleton, so that every provider of an API can hold
 * it: a singleton cannot hold a per-lifetime one.
 */
export const LogContract = contract<Log>("apiary:log");

/**
 * The base class of a provider. It holds the context that the container
 * built the provider with, and reaches the log of the API through it. A provider need not extend it: any class that fills a
 * contract is a provider.
 *
 * ```ts
 * export default class MemoryUsers extends Provider implements Users {
 *   static readonly contract = UsersContract;
 *
 *   get(id: string): User {
 *     const user = this.users.get(id);
 *     if (user === undefined) {
 *       throw new NotFoundException(`no user with id ${id}`);
 *     }
 *     this.log.info("user read", { id });
 *     return user;
 *   }
 * }
 * ```
 *
 * A per-lifetime provider names its context, and reads the call from it:
 *
 * ```ts
 * export default class RequestAudit extends Provider<Context> implements Audit {
 *   static readonly contract = AuditContract;
 *   static readonly perLifetime = true;
 *
 *   note(action: string): void {
 *     this.log.info(action, { endpoint: this.ctx.endpoint.id });
 *   }
 * }
 * ```
 *
 * A subclass with a constructor of its own passes the context on with
 * `super(ctx)`. `log` resolves at each read and not in the constructor, so
 * the build of a provider does not resolve it.
 */
export abstract class Provider<C extends Resolver = Resolver> {
  /** What the container built the provider with. */
  protected readonly ctx: C;

  constructor(ctx: C) {
    this.ctx = ctx;
  }

  /** The log of the API: the provider under {@link LogContract}. */
  protected get log(): Log {
    return this.ctx.resolve(LogContract);
  }
}
