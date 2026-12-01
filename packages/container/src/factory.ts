import type { Container, Resolver } from "./types";

import { ContainerProvider } from "./container";

/**
 * Makes a container. A server registers one class for each contract, and
 * opens one lifetime for each unit of work. The container builds nothing at
 * `register`: a singleton is built at its first resolve, and a perLifetime
 * provider at its first resolve in each lifetime.
 *
 * ```ts
 * const container = makeContainer<Context>()
 *   .register(Users, MemoryUsers)
 *   .register(Audit, RequestAudit);
 *
 * const lifetime = container.lifetime({ caller, endpoint });
 * const users = lifetime.context.resolve(Users);
 * await lifetime.dispose();
 * ```
 *
 * @returns The container.
 */
export const makeContainer = <C extends Resolver = Resolver>(): Container<C> =>
  new ContainerProvider<C>();
