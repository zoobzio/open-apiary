import type { ContainerProvider } from "./container";
import type { Contract, Lifetime, Resolver } from "./types";

import { DisposedError } from "./error";
import { build, release } from "./utils";

/**
 * One lifetime of a {@link ContainerProvider}. It holds the per-lifetime providers that
 * its resolves built, and takes each singleton from its container.
 */
export class LifetimeProvider<
  C extends Resolver = Resolver,
> implements Lifetime<C> {
  readonly context: C;

  private readonly container: ContainerProvider<C>;

  /** The per-lifetime providers, by key, in the order they were built. */
  private readonly instances = new Map<string, unknown>();

  /** The keys of the per-lifetime providers under construction. */
  private readonly stack: string[] = [];

  private closed = false;

  constructor(container: ContainerProvider<C>, base: Omit<C, keyof Resolver>) {
    this.container = container;
    this.context = { ...base, resolve: this.resolve } as C;
  }

  /** The `resolve` of the context of the lifetime. */
  private readonly resolve = <T>(contract: Contract<T>): T => {
    if (this.closed) {
      throw new DisposedError("lifetime");
    }
    const { key } = contract;
    const provider = this.container.classOf(key);
    if (provider.perLifetime !== true) {
      return this.container.root.resolve(contract);
    }
    if (this.container.disposed) {
      throw new DisposedError("container");
    }
    if (!this.instances.has(key)) {
      const instance = build(this.stack, key, () => new provider(this.context));
      this.instances.set(key, instance);
    }
    return this.instances.get(key) as T;
  };

  dispose = async (): Promise<void> => {
    this.closed = true;
    await release(this.instances);
  };
}
