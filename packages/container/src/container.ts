import type {
  Container,
  Contract,
  Resolver,
  Lifetime,
  ProviderClass,
} from "./types";

import {
  CaptiveProviderError,
  DisposedError,
  DuplicateProviderError,
  UnregisteredProviderError,
} from "./error";
import { LifetimeProvider } from "./lifetime";
import { build, release } from "./utils";

/**
 * The container that {@link makeContainer} makes. It holds the registered
 * classes and the singletons that the resolves built. Each member of the
 * {@link Container} interface is a property, so it works apart from the
 * object: `const { register } = container`.
 */
export class ContainerProvider<
  C extends Resolver = Resolver,
> implements Container<C> {
  /** The registered classes, by the key of their contract. */
  private readonly providers = new Map<string, ProviderClass<unknown, C>>();

  /** The provided classes: the default of each contract with no registered class. */
  private readonly defaults = new Map<string, ProviderClass<unknown, C>>();

  /** The singletons, by key, in the order they were built. */
  private readonly singletons = new Map<string, unknown>();

  /** The keys of the singletons under construction. */
  private readonly building: string[] = [];

  private closed = false;

  /** Whether the container is disposed. */
  get disposed(): boolean {
    return this.closed;
  }

  /**
   * Returns the class of a key: the registered one, else the provided one.
   *
   * @throws UnregisteredProviderError when the key has no class.
   */
  classOf(key: string): ProviderClass<unknown, C> {
    const provider = this.providers.get(key) ?? this.defaults.get(key);
    if (provider === undefined) {
      throw new UnregisteredProviderError(key);
    }
    return provider;
  }

  /**
   * The resolver of the singletons. A singleton takes it in its constructor,
   * so it reaches no lifetime.
   */
  readonly root: Resolver = {
    resolve: <T>(contract: Contract<T>): T => {
      if (this.closed) {
        throw new DisposedError("container");
      }
      const { key } = contract;
      const provider = this.classOf(key);
      if (provider.perLifetime === true) {
        throw new CaptiveProviderError(key);
      }
      if (!this.singletons.has(key)) {
        const instance = build(
          this.building,
          key,
          () => new provider(this.root),
        );
        this.singletons.set(key, instance);
      }
      return this.singletons.get(key) as T;
    },
  };

  register = <T>(
    contract: Contract<T>,
    provider: ProviderClass<NoInfer<T>, C>,
  ): this => {
    if (this.closed) {
      throw new DisposedError("container");
    }
    // A singleton that a resolve built would outlive the change of its class.
    if (this.providers.has(contract.key) || this.singletons.has(contract.key)) {
      throw new DuplicateProviderError(contract.key);
    }
    this.providers.set(contract.key, provider);
    return this;
  };

  provide = <T>(
    contract: Contract<T>,
    provider: ProviderClass<NoInfer<T>, C>,
  ): this => {
    if (this.closed) {
      throw new DisposedError("container");
    }
    if (this.singletons.has(contract.key)) {
      throw new DuplicateProviderError(contract.key);
    }
    this.defaults.set(contract.key, provider);
    return this;
  };

  has = (contract: Contract<unknown>): boolean =>
    this.providers.has(contract.key) || this.defaults.has(contract.key);

  lifetime = (base: Omit<C, keyof Resolver>): Lifetime<C> =>
    new LifetimeProvider(this, base);

  dispose = async (): Promise<void> => {
    this.closed = true;
    await release(this.singletons);
  };
}
