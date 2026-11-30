import { mockCaller } from "@open-apiary/testing";
import { SERVICES, makeApiary } from "open-apiary";
import { describe, expect, it } from "vitest";

import { Clock } from "../.dist/contracts.mjs";
import bundle from "../.dist/index.mjs";
import manifest from "../.dist/manifest.json";
import services from "../.dist/services.mjs";
import pkg from "../package.json";

describe("the built preset", () => {
  it("lists its endpoint, its services, and its contracts in the manifest", () => {
    expect(manifest.endpoints.map((entry) => entry.id)).toEqual(["getTime"]);
    expect(manifest.services).toEqual(["clock"]);
    expect(manifest.contracts).toBe(true);
  });

  it("exports what an API needs to take it as a preset", () => {
    for (const path of [
      "./routes/*",
      "./contracts",
      "./services",
      "./manifest.json",
    ]) {
      expect(pkg.exports).toHaveProperty([path]);
    }
  });

  it("exports the list of its sets of services, and holds it in the bundle", () => {
    expect(bundle.services).toBe(services);
    expect(services).toHaveLength(1);
    expect(services[0]?.[SERVICES][0]?.contract).toBe(Clock);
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
});
