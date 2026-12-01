import { describe, expect, it } from "vitest";

import { CircularProviderError } from "../src";
import { build, disposable, release } from "../src/utils";

describe("disposable", () => {
  it("is true for an object with a dispose function", () => {
    expect(disposable({ dispose: () => undefined })).toBe(true);
  });

  it.each([null, undefined, 1, "x", {}, { dispose: true }])(
    "is false for %j",
    (value) => {
      expect(disposable(value)).toBe(false);
    },
  );
});

describe("release", () => {
  it("disposes the last instance first, skips the rest, and empties the map", async () => {
    const log: string[] = [];
    const instances = new Map<string, unknown>([
      ["a", { dispose: () => log.push("a") }],
      ["plain", {}],
      ["b", { dispose: async () => void log.push("b") }],
    ]);
    await release(instances);
    expect(log).toEqual(["b", "a"]);
    expect(instances.size).toBe(0);
  });
});

describe("build", () => {
  it("returns what make returns, and leaves the stack as it was", () => {
    const stack = ["a"];
    expect(build(stack, "b", () => 7)).toBe(7);
    expect(stack).toEqual(["a"]);
  });

  it("throws the cycle for a key on the stack", () => {
    expect(() => build(["a", "b", "c"], "b", () => 0)).toThrow(
      CircularProviderError,
    );
    expect(() => build(["a", "b", "c"], "b", () => 0)).toThrow("b → c → b");
  });

  it("pops the key when make throws", () => {
    const stack: string[] = [];
    expect(() =>
      build(stack, "a", () => {
        throw new Error("down");
      }),
    ).toThrow("down");
    expect(stack).toEqual([]);
  });
});
