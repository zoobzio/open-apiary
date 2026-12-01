import { describe, expect, expectTypeOf, it } from "vitest";

import type { Resolver, Disposal } from "../src";

import {
  CaptiveProviderError,
  CircularProviderError,
  ContainerProvider,
  DisposedError,
  DuplicateProviderError,
  UnregisteredProviderError,
  contract,
  makeContainer,
} from "../src";

/** The context of a lifetime in the tests: a name, and the resolver. */
interface Ctx extends Resolver {
  readonly name: string;
}

interface Clock {
  now(): number;
}
const Clock = contract<Clock>("clock");

interface Greeter {
  greet(): string;
}
const Greeter = contract<Greeter>("greeter");

/** A singleton that counts how often it is built. */
class FixedClock implements Clock {
  static built = 0;
  constructor() {
    FixedClock.built += 1;
  }
  now(): number {
    return 42;
  }
}

/** A per-lifetime provider that reads its context and a singleton. */
class LifetimeGreeter implements Greeter {
  static readonly perLifetime = true;
  private readonly clock: Clock;
  constructor(private readonly ctx: Ctx) {
    this.clock = ctx.resolve(Clock);
  }
  greet(): string {
    return `${this.ctx.name} at ${this.clock.now()}`;
  }
}

/** Makes a class that records its disposal under a label. */
const tracked = (label: string, log: string[], perLifetime: boolean) =>
  perLifetime
    ? class implements Disposal {
        static readonly perLifetime = true;
        dispose = (): void => {
          log.push(label);
        };
      }
    : class implements Disposal {
        dispose = async (): Promise<void> => {
          await Promise.resolve();
          log.push(label);
        };
      };

describe("contract", () => {
  it("holds its key and is frozen", () => {
    expect(Clock).toEqual({ key: "clock" });
    expect(Object.isFrozen(Clock)).toBe(true);
  });

  it("rejects an empty key", () => {
    expect(() => contract("")).toThrow(TypeError);
  });
});

describe("a singleton", () => {
  it("is built at the first resolve, and once", () => {
    FixedClock.built = 0;
    const container = makeContainer<Ctx>().register(Clock, FixedClock);
    expect(FixedClock.built).toBe(0);

    const one = container.lifetime({ name: "one" });
    const two = container.lifetime({ name: "two" });
    const clock = one.context.resolve(Clock);
    expect(two.context.resolve(Clock)).toBe(clock);
    expect(FixedClock.built).toBe(1);
    expectTypeOf(clock).toEqualTypeOf<Clock>();
  });

  it("cannot resolve a per-lifetime provider", () => {
    class Holder {
      constructor(ctx: Resolver) {
        ctx.resolve(Greeter);
      }
    }
    const Holder_ = contract<Holder>("holder");
    const container = makeContainer<Ctx>()
      .register(Clock, FixedClock)
      .register(Greeter, LifetimeGreeter)
      .register(Holder_, Holder);
    const { context } = container.lifetime({ name: "one" });
    expect(() => context.resolve(Holder_)).toThrow(CaptiveProviderError);
  });
});

describe("a per-lifetime provider", () => {
  const container = makeContainer<Ctx>()
    .register(Clock, FixedClock)
    .register(Greeter, LifetimeGreeter);

  it("is built once in a lifetime, from the context of the lifetime", () => {
    const { context } = container.lifetime({ name: "one" });
    const greeter = context.resolve(Greeter);
    expect(greeter.greet()).toBe("one at 42");
    expect(context.resolve(Greeter)).toBe(greeter);
  });

  it("is built again in another lifetime", () => {
    const one = container.lifetime({ name: "one" }).context.resolve(Greeter);
    const two = container.lifetime({ name: "two" }).context.resolve(Greeter);
    expect(two).not.toBe(one);
    expect(two.greet()).toBe("two at 42");
  });

  it("resolves through a destructured resolve", () => {
    const { resolve } = container.lifetime({ name: "one" }).context;
    expect(resolve(Greeter).greet()).toBe("one at 42");
  });
});

describe("register", () => {
  it("rejects a second class under one contract", () => {
    const container = makeContainer().register(Clock, FixedClock);
    expect(() => container.register(Clock, FixedClock)).toThrow(
      DuplicateProviderError,
    );
  });

  it("matches a contract by its key", () => {
    const container = makeContainer().register(Clock, FixedClock);
    const again = contract<Clock>("clock");
    expect(container.has(again)).toBe(true);
    expect(container.has(Greeter)).toBe(false);
    expect(container.lifetime({}).context.resolve(again).now()).toBe(42);
  });

  it("rejects a class that does not satisfy the contract", () => {
    class Broken {
      later(): number {
        return 0;
      }
    }
    // @ts-expect-error -- `Broken` has no `now`
    makeContainer().register(Clock, Broken);
  });
});

describe("provide", () => {
  class LateClock implements Clock {
    now(): number {
      return 7;
    }
  }

  it("fills a contract that no class is registered under", () => {
    const container = makeContainer().provide(Clock, FixedClock);
    expect(container.has(Clock)).toBe(true);
    expect(container.lifetime({}).context.resolve(Clock).now()).toBe(42);
  });

  it("gives way to a later provide", () => {
    const container = makeContainer()
      .provide(Clock, FixedClock)
      .provide(Clock, LateClock);
    expect(container.lifetime({}).context.resolve(Clock).now()).toBe(7);
  });

  it("gives way to a registered class, before it or after it", () => {
    const after = makeContainer()
      .provide(Clock, LateClock)
      .register(Clock, FixedClock);
    expect(after.lifetime({}).context.resolve(Clock).now()).toBe(42);
    const before = makeContainer()
      .register(Clock, FixedClock)
      .provide(Clock, LateClock);
    expect(before.lifetime({}).context.resolve(Clock).now()).toBe(42);
  });

  it("rejects a change of the class of a singleton that a resolve built", () => {
    const container = makeContainer().provide(Clock, FixedClock);
    container.lifetime({}).context.resolve(Clock);
    expect(() => container.provide(Clock, LateClock)).toThrow(
      DuplicateProviderError,
    );
    expect(() => container.register(Clock, LateClock)).toThrow(
      DuplicateProviderError,
    );
  });

  it("rejects a provide after a dispose", async () => {
    const container = makeContainer();
    await container.dispose();
    expect(() => container.provide(Clock, FixedClock)).toThrow(DisposedError);
  });
});

describe("resolve", () => {
  it("throws for a contract with no class", () => {
    const { context } = makeContainer().lifetime({});
    expect(() => context.resolve(Clock)).toThrow(UnregisteredProviderError);
    expect(() => context.resolve(Clock)).toThrow(/"clock"/);
  });

  it("throws for a cycle, with its path", () => {
    const A = contract<object>("a");
    const B = contract<object>("b");
    const container = makeContainer()
      .register(
        A,
        class {
          constructor(ctx: Resolver) {
            ctx.resolve(B);
          }
        },
      )
      .register(
        B,
        class {
          constructor(ctx: Resolver) {
            ctx.resolve(A);
          }
        },
      );
    const { context } = container.lifetime({});
    let caught: unknown;
    try {
      context.resolve(A);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CircularProviderError);
    expect((caught as CircularProviderError).path).toEqual(["a", "b", "a"]);
    // The failure leaves no provider half built.
    expect(() => context.resolve(B)).toThrow(CircularProviderError);
  });

  it("builds again after a constructor that throws", () => {
    let fail = true;
    const Flaky = contract<object>("flaky");
    const container = makeContainer().register(
      Flaky,
      class {
        constructor() {
          if (fail) {
            throw new Error("down");
          }
        }
      },
    );
    const { context } = container.lifetime({});
    expect(() => context.resolve(Flaky)).toThrow("down");
    fail = false;
    expect(context.resolve(Flaky)).toBeDefined();
  });
});

describe("dispose", () => {
  const A = contract<Disposal>("a");
  const B = contract<Disposal>("b");
  const S = contract<Disposal>("s");

  it("disposes the per-lifetime providers of a lifetime, the last one first", async () => {
    const log: string[] = [];
    const container = makeContainer()
      .register(A, tracked("a", log, true))
      .register(B, tracked("b", log, true))
      .register(S, tracked("s", log, false));
    const lifetime = container.lifetime({});
    lifetime.context.resolve(A);
    lifetime.context.resolve(B);
    lifetime.context.resolve(S);

    await lifetime.dispose();
    expect(log).toEqual(["b", "a"]);
    expect(() => lifetime.context.resolve(A)).toThrow(DisposedError);

    await lifetime.dispose();
    expect(log).toEqual(["b", "a"]);
  });

  it("disposes only what was built", async () => {
    const log: string[] = [];
    const container = makeContainer().register(A, tracked("a", log, true));
    await container.lifetime({}).dispose();
    expect(log).toEqual([]);
  });

  it("disposes the singletons with the container", async () => {
    const log: string[] = [];
    const container = makeContainer()
      .register(S, tracked("s", log, false))
      .register(A, tracked("a", log, true));
    const lifetime = container.lifetime({});
    lifetime.context.resolve(S);

    await container.dispose();
    expect(log).toEqual(["s"]);
    expect(() => lifetime.context.resolve(S)).toThrow(DisposedError);
    expect(() => lifetime.context.resolve(A)).toThrow(DisposedError);
    expect(() => container.register(B, tracked("b", log, false))).toThrow(
      DisposedError,
    );
  });

  it("disposes every provider when one fails", async () => {
    const log: string[] = [];
    const failing = class implements Disposal {
      static readonly perLifetime = true;
      dispose = (): void => {
        throw new Error("stuck");
      };
    };
    const container = makeContainer()
      .register(A, tracked("a", log, true))
      .register(B, failing);
    const lifetime = container.lifetime({});
    lifetime.context.resolve(A);
    lifetime.context.resolve(B);
    await expect(lifetime.dispose()).rejects.toThrow("stuck");
    expect(log).toEqual(["a"]);
  });

  it("throws several failures as one AggregateError", async () => {
    const failing = () =>
      class implements Disposal {
        static readonly perLifetime = true;
        dispose = (): void => {
          throw new Error("stuck");
        };
      };
    const container = makeContainer()
      .register(A, failing())
      .register(B, failing());
    const lifetime = container.lifetime({});
    lifetime.context.resolve(A);
    lifetime.context.resolve(B);
    await expect(lifetime.dispose()).rejects.toBeInstanceOf(AggregateError);
  });
});

describe("makeContainer", () => {
  it("builds a ContainerProvider, whose members work apart from it", () => {
    const container = makeContainer();
    expect(container).toBeInstanceOf(ContainerProvider);
    const { register, has } = container;
    expect(register(Clock, FixedClock)).toBe(container);
    expect(has(Clock)).toBe(true);
  });
});
