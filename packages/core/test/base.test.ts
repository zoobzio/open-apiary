import type { Bundle, Context, Log, LogData } from "@open-apiary/schema";

import { CaptiveProviderError, makeContainer } from "@open-apiary/container";
import {
  apiary as define,
  LogContract,
  NotFoundException,
  Provider,
} from "@open-apiary/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { makeApiary } from "../src/factory";
import { StdoutLog } from "../src/providers";
import { anonymous } from "./fixture";

/** The entries that a {@link MemoryLog} took. */
const entries: { level: string; message: string; data?: LogData }[] = [];

/** A log that keeps its entries, in place of the one that writes. */
class MemoryLog implements Log {
  static readonly contract = LogContract;
  debug(message: string, data?: LogData): void {
    entries.push({ level: "debug", message, data });
  }
  info(message: string, data?: LogData): void {
    entries.push({ level: "info", message, data });
  }
  warn(message: string, data?: LogData): void {
    entries.push({ level: "warn", message, data });
  }
  error(message: string, data?: LogData): void {
    entries.push({ level: "error", message, data });
  }
}

/** A provider that greets, or refuses to. */
interface Greeter {
  greet(name: string): string;
}
const Greeter = define.contract<Greeter>("greeter");

class LoudGreeter extends Provider implements Greeter {
  static readonly contract = Greeter;
  greet(name: string): string {
    if (name === "nobody") {
      this.log.warn("refused", { name });
      throw new NotFoundException("no such name");
    }
    this.log.info("greeted", { name });
    return `HELLO ${name}`;
  }
}

/** A per-lifetime provider, which reads the call from its context. */
class CallGreeter extends Provider<Context> implements Greeter {
  static readonly contract = Greeter;
  static readonly perLifetime = true;
  greet(name: string): string {
    this.log.info("greeted", { name, endpoint: this.ctx.endpoint.id });
    return `hello ${name}`;
  }
}

const greet = define
  .GET("/greet/{name}", { path: z.object({ name: z.string() }) }, z.string())
  .handle((ctx, input) => ctx.resolve(Greeter).greet(input.path.name))
  .withExceptions(NotFoundException);

const over = (...providers: NonNullable<Bundle["providers"]>) =>
  makeApiary({
    endpoints: {
      getGreet: {
        id: "getGreet",
        method: "GET",
        route: "/greet/{name}",
        status: 200,
        scopes: [],
        tags: [],
        load: () => Promise.resolve({ default: greet }),
      },
    },
    providers,
  } satisfies Bundle);

afterEach(() => {
  entries.length = 0;
  vi.restoreAllMocks();
});

describe("the log of an API", () => {
  it("provides a log to a container with none", () => {
    const container = makeContainer<Context>();
    makeApiary({ endpoints: {} }, { container });
    expect(container.root.resolve(LogContract)).toBeInstanceOf(StdoutLog);
  });

  it("keeps the class that the container has under a base contract", () => {
    const container = makeContainer<Context>().provide(LogContract, MemoryLog);
    makeApiary({ endpoints: {} }, { container });
    // A second engine over the container provides nothing again.
    container.root.resolve(LogContract);
    expect(() => makeApiary({ endpoints: {} }, { container })).not.toThrow();
    expect(container.root.resolve(LogContract)).toBeInstanceOf(MemoryLog);
  });

  it("takes the class of the bundle in place of its own", async () => {
    const apiary = over(MemoryLog, LoudGreeter);
    const { body } = await apiary.invoke(
      "getGreet",
      { path: { name: "ada" } },
      anonymous,
    );
    expect(body).toBe("HELLO ada");
    expect(entries).toEqual([
      { level: "info", message: "greeted", data: { name: "ada" } },
    ]);
  });

  it("answers with the exception that a provider throws", async () => {
    const apiary = over(MemoryLog, LoudGreeter);
    const result = await apiary.respond(
      "getGreet",
      { path: { name: "nobody" } },
      anonymous,
    );
    expect(result).toMatchObject({
      status: 404,
      body: { code: "not_found", detail: "no such name" },
    });
    expect(entries).toEqual([
      { level: "warn", message: "refused", data: { name: "nobody" } },
    ]);
  });

  it("has the log on the context of a handler", async () => {
    const hello = define.GET("/hello", {}, z.string()).handle((ctx) => {
      ctx.log.info("hello", { endpoint: ctx.endpoint.id });
      return "hello";
    });
    const apiary = makeApiary({
      endpoints: {
        getHello: {
          id: "getHello",
          method: "GET",
          route: "/hello",
          status: 200,
          scopes: [],
          tags: [],
          load: () => Promise.resolve({ default: hello }),
        },
      },
      providers: [MemoryLog],
    } satisfies Bundle);
    await apiary.invoke("getHello", {}, anonymous);
    expect(entries).toEqual([
      { level: "info", message: "hello", data: { endpoint: "getHello" } },
    ]);
  });

  it("reaches the log from a per-lifetime provider", async () => {
    const apiary = over(MemoryLog, CallGreeter);
    await apiary.invoke("getGreet", { path: { name: "ada" } }, anonymous);
    expect(entries[0]?.data).toEqual({
      name: "ada",
      endpoint: "getGreetByName",
    });
  });

  it("refuses a per-lifetime log to a singleton", async () => {
    class LifetimeLog extends MemoryLog {
      static readonly perLifetime = true;
    }
    const apiary = over(LifetimeLog, LoudGreeter);
    await expect(
      apiary.invoke("getGreet", { path: { name: "ada" } }, anonymous),
    ).rejects.toThrow(CaptiveProviderError);
  });
});

describe("StdoutLog", () => {
  const written = () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    return () =>
      spy.mock.calls.map(
        ([line]) => JSON.parse(String(line)) as Record<string, unknown>,
      );
  };

  it("writes one line of JSON for each entry at its level or over", () => {
    const lines = written();
    const log = new StdoutLog();
    log.debug("quiet");
    log.info("started", { port: 3000 });
    log.warn("slow");
    log.error("failed", { error: new Error("boom", { cause: "why" }) });
    expect(lines()).toMatchObject([
      { level: "info", message: "started", port: 3000 },
      { level: "warn", message: "slow" },
      {
        level: "error",
        message: "failed",
        error: { name: "Error", message: "boom", cause: "why" },
      },
    ]);
    expect(lines()[0]?.time).toEqual(expect.any(String));
  });

  it("writes from the level of a subclass", () => {
    class VerboseLog extends StdoutLog {
      protected override readonly level = "debug";
    }
    const lines = written();
    new VerboseLog().debug("loud");
    expect(lines()).toMatchObject([{ level: "debug", message: "loud" }]);
  });

  it("keeps its own members over those of the data, and an entry whose data refuses JSON", () => {
    const lines = written();
    const log = new StdoutLog();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    log.info("named", { level: "mine", big: 1n });
    log.info("round", { cycle });
    expect(lines()).toMatchObject([
      { level: "info", message: "named", big: "1" },
      { level: "info", message: "round" },
    ]);
    expect(lines()[1]).not.toHaveProperty("cycle");
  });
});
