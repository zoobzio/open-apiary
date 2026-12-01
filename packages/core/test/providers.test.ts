import type { Disposal } from "@open-apiary/container";
import type { Bundle, Context } from "@open-apiary/schema";

import {
  DisposedError,
  DuplicateProviderError,
  UnregisteredProviderError,
  makeContainer,
} from "@open-apiary/container";
import { ConflictException, apiary as define } from "@open-apiary/schema";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import { UnfilledContractsError } from "../src/error";
import { makeApiary } from "../src/factory";
import { invoke } from "../src/invoke";
import { anonymous } from "./fixture";

/** A counter of the calls of the API: a singleton. */
interface Counter {
  next(): number;
}
const Counter = define.contract<Counter>("counter");

/** What one call knows of itself: a per-lifetime provider. */
interface Trace {
  describe(): string;
}
const Trace = define.contract<Trace>("trace");

/** What the tests read after a call. */
const log: string[] = [];

class MemoryCounter implements Counter, Disposal {
  private count = 0;
  next(): number {
    this.count += 1;
    return this.count;
  }
  dispose(): void {
    log.push("counter disposed");
  }
}

class CallTrace implements Trace, Disposal {
  static readonly perLifetime = true;
  private readonly n: number;
  constructor(private readonly ctx: Context) {
    this.n = ctx.resolve(Counter).next();
  }
  describe(): string {
    const subject = String(this.ctx.caller?.subject ?? "anonymous");
    return `${this.ctx.endpoint.id} #${this.n} by ${subject}`;
  }
  async dispose(): Promise<void> {
    await Promise.resolve();
    log.push(`trace ${this.n} disposed`);
  }
}

/** Resolves the trace twice, so the test sees one instance in a call. */
const trace = define
  .GET("/trace", {}, z.object({ trace: z.string(), same: z.boolean() }))
  .handle((ctx) => {
    const one = ctx.resolve(Trace);
    expectTypeOf(one).toEqualTypeOf<Trace>();
    return { trace: one.describe(), same: ctx.resolve(Trace) === one };
  });

/** Resolves the trace, then fails. */
const fail = define
  .GET("/fail", {}, z.null())
  .handle((ctx) => {
    ctx.resolve(Trace);
    throw new ConflictException("no");
  })
  .withExceptions(ConflictException);

const bundle = {
  endpoints: {
    getTrace: {
      id: "getTrace",
      method: "GET",
      route: "/trace",
      status: 200,
      scopes: [],
      tags: [],
      load: () => Promise.resolve({ default: trace }),
    },
    getFail: {
      id: "getFail",
      method: "GET",
      route: "/fail",
      status: 200,
      scopes: [],
      tags: [],
      load: () => Promise.resolve({ default: fail }),
    },
  },
} satisfies Bundle;

describe("an engine with registered classes", () => {
  it("resolves a per-lifetime provider once for a call, and again for the next", async () => {
    log.length = 0;
    const apiary = makeApiary(bundle)
      .register(Counter, MemoryCounter)
      .register(Trace, CallTrace);

    const first = await apiary.invoke("getTrace", {}, anonymous);
    expect(first.body).toEqual({
      trace: "getTrace #1 by anonymous",
      same: true,
    });
    // The per-lifetime provider ends with the call. The singleton stays.
    expect(log).toEqual(["trace 1 disposed"]);

    const second = await apiary.invoke(
      "getTrace",
      {},
      { scopes: [], subject: "ada" },
    );
    expect(second.body.trace).toBe("getTrace #2 by ada");
    expect(log).toEqual(["trace 1 disposed", "trace 2 disposed"]);
  });

  it("disposes the lifetime of a handler that throws, and keeps its error", async () => {
    log.length = 0;
    const apiary = makeApiary(bundle)
      .register(Counter, MemoryCounter)
      .register(Trace, CallTrace);
    await expect(
      apiary.respond("getFail", {}, anonymous),
    ).resolves.toMatchObject({
      status: 409,
      body: { code: "conflict", detail: "no" },
    });
    expect(log).toEqual(["trace 1 disposed"]);
  });

  it("throws from the handler for a contract with no class", async () => {
    const onError = vi.fn();
    const apiary = makeApiary(bundle, { onError }).register(
      Counter,
      MemoryCounter,
    );
    const call = apiary.invoke("getTrace", {}, anonymous);
    await expect(call).rejects.toThrow(UnregisteredProviderError);
    await expect(call).rejects.toMatchObject({ key: "trace" });
    // `respond` answers with a 500 and reports the error.
    const result = await apiary.respond("getTrace", {}, anonymous);
    expect(result.status).toBe(500);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(
      UnregisteredProviderError,
    );
  });

  it("rejects a second class under one contract", () => {
    const apiary = makeApiary(bundle).register(Counter, MemoryCounter);
    expect(() => apiary.register(Counter, MemoryCounter)).toThrow(
      DuplicateProviderError,
    );
  });

  it("rejects a class that does not satisfy the contract", () => {
    // @ts-expect-error -- `CallTrace` has no `next`
    makeApiary(bundle).register(Counter, CallTrace);
  });

  it("disposes the singletons with the engine", async () => {
    log.length = 0;
    const apiary = makeApiary(bundle)
      .register(Counter, MemoryCounter)
      .register(Trace, CallTrace);
    await apiary.invoke("getTrace", {}, anonymous);
    await apiary.dispose();
    expect(log).toEqual(["trace 1 disposed", "counter disposed"]);
    await expect(apiary.invoke("getTrace", {}, anonymous)).rejects.toThrow(
      DisposedError,
    );
  });

  it("takes the container of the options", async () => {
    const container = makeContainer<Context>()
      .register(Counter, MemoryCounter)
      .register(Trace, CallTrace);
    const apiary = makeApiary(bundle, { container });
    const { body } = await apiary.invoke("getTrace", {}, anonymous);
    expect(body.trace).toBe("getTrace #1 by anonymous");
  });
});

describe("invoke with one endpoint", () => {
  it("resolves from the container of the options", async () => {
    const container = makeContainer<Context>()
      .register(Counter, MemoryCounter)
      .register(Trace, CallTrace);
    const { body } = await invoke(trace, {}, anonymous, { container });
    expect(body).toEqual({ trace: "getTrace #1 by anonymous", same: true });
  });

  it("has no provider without a container", async () => {
    await expect(invoke(trace, {}, anonymous)).rejects.toThrow(
      UnregisteredProviderError,
    );
  });

  it("throws the error of a dispose after a handler that returned", async () => {
    class Stuck implements Trace, Disposal {
      static readonly perLifetime = true;
      describe(): string {
        return "stuck";
      }
      dispose(): void {
        throw new Error("stuck");
      }
    }
    const container = makeContainer<Context>().register(Trace, Stuck);
    await expect(invoke(trace, {}, anonymous, { container })).rejects.toThrow(
      "stuck",
    );
    // After a handler that threw, the error of the handler wins.
    await expect(
      invoke(fail, {}, anonymous, { container }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("an engine over a bundle with providers", () => {
  /** A counter that starts high, so a test tells it from the other. */
  class HighCounter implements Counter {
    private count = 100;
    next(): number {
      this.count += 1;
      return this.count;
    }
  }

  /** The classes as files under `providers/` export them. */
  class ShippedHigh extends HighCounter {
    static readonly contract = Counter;
  }
  class ShippedCounter extends MemoryCounter {
    static readonly contract = Counter;
  }
  class ShippedTrace extends CallTrace {
    static readonly contract = Trace;
  }

  const shipped = {
    ...bundle,
    providers: [ShippedHigh, ShippedCounter, ShippedTrace],
    contracts: ["counter", "trace"],
  } satisfies Bundle;

  it("resolves the classes that the bundle ships, with no register", async () => {
    const apiary = makeApiary(shipped);
    const { body } = await apiary.invoke("getTrace", {}, anonymous);
    // The later class takes the contract of the earlier one.
    expect(body.trace).toBe("getTrace #1 by anonymous");
  });

  it("takes a registered class in place of one of the bundle", async () => {
    const apiary = makeApiary(shipped).register(Counter, HighCounter);
    const { body } = await apiary.invoke("getTrace", {}, anonymous);
    expect(body.trace).toBe("getTrace #101 by anonymous");
  });

  it("provides the classes to a container of the options", () => {
    const container = makeContainer<Context>();
    makeApiary(shipped, { container });
    expect(container.has(Counter)).toBe(true);
    expect(container.has(Trace)).toBe(true);
  });

  it("passes the check when a class fills every contract", () => {
    expect(() => makeApiary(shipped).check()).not.toThrow();
  });

  it("fails the check, and each call, with every contract that no class fills", async () => {
    const open = {
      ...bundle,
      providers: [ShippedCounter],
      contracts: ["counter", "mailer", "trace"],
    } satisfies Bundle;
    const onError = vi.fn();
    const apiary = makeApiary(open, { onError });
    const error = (() => {
      try {
        apiary.check();
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(UnfilledContractsError);
    expect((error as UnfilledContractsError).contracts).toEqual([
      "mailer",
      "trace",
    ]);
    await expect(apiary.invoke("getTrace", {}, anonymous)).rejects.toThrow(
      UnfilledContractsError,
    );
    // `respond` answers with a 500 and reports the error.
    expect((await apiary.respond("getTrace", {}, anonymous)).status).toBe(500);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(UnfilledContractsError);
  });

  it("counts a registered class as one that fills a contract", () => {
    const apiary = makeApiary({ ...bundle, contracts: ["counter", "trace"] })
      .register(Counter, MemoryCounter)
      .register(Trace, CallTrace);
    expect(() => apiary.check()).not.toThrow();
  });
});
