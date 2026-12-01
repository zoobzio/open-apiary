import { mockCaller } from "@open-apiary/testing";
import { makeApiary } from "open-apiary";
import { describe, expect, it } from "vitest";

import type { Clock } from "../.dist/types.mjs";

import { ClockContract } from "../.dist/contracts.mjs";
import bundle from "../.dist/index.mjs";
import manifest from "../.dist/manifest.json";
import providers from "../.dist/providers.mjs";
import pkg from "../package.json";

describe("the built preset", () => {
  it("lists its endpoint, its providers, and its contracts in the manifest", () => {
    expect(manifest.endpoints.map((entry) => entry.id)).toEqual(["getTime"]);
    expect(manifest.providers).toEqual(["clock"]);
    expect(manifest.contracts).toEqual(["clock"]);
    expect(manifest.types).toBe(true);
  });

  it("exports what an API needs to take it as a preset", () => {
    for (const path of [
      "./routes/*",
      "./contracts",
      "./providers",
      "./types",
      "./manifest.json",
    ]) {
      expect(pkg.exports).toHaveProperty([path]);
    }
  });

  it("exports the list of its provider classes, and holds it in the bundle", () => {
    expect(bundle.providers).toBe(providers);
    expect(providers).toHaveLength(1);
    expect(providers[0]?.contract).toBe(ClockContract);
    expect(bundle.contracts).toEqual(["clock"]);
  });

  it("exports the interface of its contract as a type", () => {
    const fixed: Clock = { now: () => new Date(0) };
    expect(fixed.now().getTime()).toBe(0);
  });

  it("fills its own contract, so a server registers nothing", async () => {
    const { status, body } = await makeApiary(bundle).invoke(
      "getTime",
      {},
      mockCaller(),
    );
    expect(status).toBe(200);
    expect(Number.isNaN(Date.parse(body.time))).toBe(false);
  });

  it("passes the check: a class fills every contract", () => {
    expect(() => makeApiary(bundle).check()).not.toThrow();
  });
});
