/**
 * The token of a provider. A handler resolves a provider by its contract, and a
 * server registers a class under it. `key` is the identity: two contracts
 * with one key name one provider, so a module that loads twice still shares
 * it. The type parameter is the interface of the provider. It exists only in
 * the types.
 */
export interface Contract<T> {
  readonly key: string;

  /** Carries the type of the provider. No contract has a value under it. */
  readonly "~type"?: T;
}

/** What resolves a provider: a container, or one lifetime of it. */
export interface Resolver {
  /**
   * Returns the provider of a contract.
   *
   * @throws UnregisteredProviderError when no class is registered under the
   * contract.
   * @throws CircularProviderError when the provider needs itself to be built.
   * @throws CaptiveProviderError when a singleton asks for a per-lifetime provider.
   * @throws DisposedError when the container or the lifetime is disposed.
   */
  resolve: <T>(contract: Contract<T>) => T;
}

/**
 * The disposal hook of a provider. A provider that holds a resource, such as a
 * connection, implements `dispose` to release it. The container awaits it
 * once: at the end of the lifetime for a per-lifetime provider, and when the container
 * is disposed for a singleton.
 */
export interface Disposal {
  dispose?: () => void | Promise<void>;
}

/**
 * A class that a container builds a provider from. The static `perLifetime` is the
 * switch of how long its provider lives:
 *
 * - Absent or `false`, the provider is a singleton. The container builds it at
 *   the first resolve and keeps it. The constructor takes a resolver that
 *   resolves singletons only.
 * - `true`, the provider is per lifetime. Each lifetime builds its own at the first
 *   resolve. The constructor takes the context of the lifetime, which also
 *   resolves.
 *
 * ```ts
 * class RequestAudit implements Audit {
 *   static readonly perLifetime = true;
 *   constructor(ctx: Context) {
 *     this.caller = ctx.caller;
 *   }
 * }
 * ```
 *
 * The constructor is synchronous. A provider that needs another resolves it
 * from its argument.
 */
export type ProviderClass<T, C extends Resolver = Resolver> =
  | { new (ctx: Resolver): T; readonly perLifetime?: false }
  | { new (ctx: C): T; readonly perLifetime: true };

/**
 * The lifetime of one unit of work, such as a request: what
 * `container.lifetime` opens. `context` is what the lifetime was opened with, plus `resolve`. A
 * per-lifetime provider is built once in the lifetime. A singleton comes from the
 * container.
 */
export interface Lifetime<C extends Resolver = Resolver> {
  readonly context: C;

  /**
   * Disposes the per-lifetime providers that the lifetime built, the last one first,
   * and closes the lifetime. A second call does nothing. Every provider is
   * disposed even when one fails: one failure is thrown as it is, and several
   * as an `AggregateError`.
   */
  dispose: () => Promise<void>;
}

/**
 * A registry of provider classes by contract. `C` is the context of a lifetime:
 * what a per-lifetime provider takes in its constructor.
 */
export interface Container<C extends Resolver = Resolver> {
  /**
   * Registers a class under a contract. The class builds a value that
   * satisfies the interface of the contract. Returns the container.
   *
   * A class that `provide` set under the contract gives way to it.
   *
   * @throws DuplicateProviderError when the contract has a registered class
   * already, or when a resolve built its singleton already.
   * @throws DisposedError when the container is disposed.
   */
  register: <T>(
    contract: Contract<T>,
    provider: ProviderClass<NoInfer<T>, C>,
  ) => Container<C>;

  /**
   * Provides the class of a contract: the one that a resolve builds unless
   * a `register` put another in its place. The engine of an API provides
   * the classes of its bundle this way. A later `provide` replaces an earlier one, and a
   * `register` replaces both, at any time before the first resolve builds
   * the provider. Returns the container.
   *
   * @throws DuplicateProviderError when a resolve built the singleton of the
   * contract already.
   * @throws DisposedError when the container is disposed.
   */
  provide: <T>(
    contract: Contract<T>,
    provider: ProviderClass<NoInfer<T>, C>,
  ) => Container<C>;

  /** Whether a class is registered or provided under the contract. */
  has: (contract: Contract<unknown>) => boolean;

  /**
   * The resolver of the singletons: what a singleton takes in its
   * constructor. It resolves outside a lifetime, so its `resolve` throws
   * `CaptiveProviderError` for a per-lifetime provider.
   */
  readonly root: Resolver;

  /**
   * Opens a lifetime. `base` is the context of the lifetime less its `resolve`,
   * which the lifetime adds.
   */
  lifetime: (base: Omit<C, keyof Resolver>) => Lifetime<C>;

  /**
   * Disposes the singletons that the container built, the last one first,
   * and closes the container. A second call does nothing. The errors are as
   * those of {@link Lifetime.dispose}.
   */
  dispose: () => Promise<void>;
}
