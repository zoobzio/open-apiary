import type { Bundle, Manifest, RouteModule } from "@open-apiary/schema";
import type { FoundEndpoint } from "../src/types";

import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEFINITION, apiary } from "@open-apiary/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { build, generate } from "../src/build";
import { inputs } from "../src/bundle";
import { contracts, manifest, providers } from "../src/emit";
import { InvalidPresetError, InvalidSourceError } from "../src/error";
import { loadConfig } from "../src/load";
import {
  compose,
  loadPreset,
  packageOf,
  readPresets,
  routeOf,
  stub,
  stubPath,
} from "../src/preset";
import { validateSource } from "../src/validate";
import {
  FIXTURES,
  PROJECT,
  ROOT,
  endpointOf,
  foundOf,
  thrown,
} from "./helpers";

/** The root of the consumer: a project with a source and one preset. */
const CONSUMER = fileURLToPath(new URL("consumer", FIXTURES));

/**
 * A project under the consumer with no source directory: its API is its
 * presets and no more. The preset resolves from the consumer above it.
 */
const BARE = join(CONSUMER, "bare");

/** The output directory of the consumer. */
const DIST = join(CONSUMER, ".dist");

/** The name of the preset of the consumer. */
const PRESET = "@fixture/preset";

/** The same preset, as a sub-path of its package. */
const NESTED = "@fixture/preset/nested/api";

/** Imports a module fresh: the query defeats the module cache. */
const load = async <T>(path: string): Promise<T> =>
  import(`${pathToFileURL(path).href}?t=${Date.now()}`);

/** Removes what a build wrote, so the consumer is as it was. */
const clean = async (): Promise<void> => {
  await rm(DIST, { recursive: true, force: true });
  await rm(join(CONSUMER, ".apiary"), { recursive: true, force: true });
};

/** The lines of the providers module that spell the type of a provider. */
const PROVIDER_TYPE = [
  "// oxlint-disable-next-line typescript/no-explicit-any -- a provider takes the context of its lifetime",
  "type Provider = (abstract new (ctx: any) => unknown) & {",
  "  readonly contract: { readonly key: string };",
  "  readonly perLifetime?: boolean;",
  "};",
];

const Out = z.object({ ok: z.boolean() });
const make = (route: `/${string}`) =>
  apiary.GET(route, {}, Out).handle(() => ({ ok: true }));

/** Makes an endpoint as a preset brings it. */
const inheritedOf = (
  endpoint: Parameters<typeof endpointOf>[0],
  id: string,
  preset = PRESET,
): FoundEndpoint => ({
  ...endpointOf(endpoint, `.apiary/routes/${id}.ts`),
  preset,
});

afterAll(clean);

describe("packageOf", () => {
  it("names the package of a preset, with or without a sub-path", () => {
    expect(packageOf("auth-api")).toBe("auth-api");
    expect(packageOf("apis/auth/v2")).toBe("apis");
    expect(packageOf("@acme/auth-api")).toBe("@acme/auth-api");
    expect(packageOf("@acme/apis/auth/v2")).toBe("@acme/apis");
  });
});

describe("readPresets", () => {
  it("reads the manifest of each preset from the project root", () => {
    const [preset, ...rest] = readPresets([PRESET], CONSUMER);
    expect(rest).toEqual([]);
    expect(preset?.name).toBe(PRESET);
    expect(preset?.manifest.endpoints.map((entry) => entry.id)).toEqual([
      "getHealth",
      "getPing",
    ]);
    expect(preset?.manifest.providers).toEqual(["pinger"]);
  });

  it("reads the manifest of a sub-path of a package", () => {
    const [preset] = readPresets([NESTED], CONSUMER);
    expect(preset?.name).toBe(NESTED);
    expect(preset?.manifest.endpoints.map((entry) => entry.id)).toEqual([
      "getHealth",
      "getPing",
    ]);
  });

  it("rejects a sub-path of a package that the project does not depend on", () => {
    const error = thrown(
      () => readPresets([NESTED], PROJECT),
      InvalidPresetError,
    );
    expect(error.preset).toBe(NESTED);
    expect(error.message).toContain(
      'list "@fixture/preset" under `dependencies`',
    );
  });

  it("names the export that a sub-path with no manifest lacks", () => {
    const error = thrown(
      () => readPresets(["@fixture/preset/absent"], CONSUMER),
      InvalidPresetError,
    );
    expect(error.message).toContain("list `./absent/manifest.json`");
  });

  it("reads nothing for no preset", () => {
    expect(readPresets([], "/nowhere")).toEqual([]);
  });

  it("rejects a preset that the project does not depend on", () => {
    const error = thrown(
      () => readPresets([PRESET], PROJECT),
      InvalidPresetError,
    );
    expect(error.preset).toBe(PRESET);
    expect(error.message).toContain("is not a dependency of the project");
  });

  it("rejects a dependency with no manifest", () => {
    // The consumer depends on zod, which no build of the kit wrote.
    const error = thrown(
      () => readPresets(["zod"], CONSUMER),
      InvalidPresetError,
    );
    expect(error.message).toContain("has no `manifest.json`");
  });
});

describe("loadPreset", () => {
  it("imports each route module and points each endpoint at its stub", async () => {
    const [preset] = readPresets([PRESET], CONSUMER);
    const found = await loadPreset(preset!, CONSUMER);
    expect(
      found.map((item) => [
        item.preset,
        item.definition.method,
        item.definition.route,
        item.file,
      ]),
    ).toEqual([
      [PRESET, "GET", "/health", stubPath(CONSUMER, "getHealth")],
      [PRESET, "GET", "/ping", stubPath(CONSUMER, "getPing")],
    ]);
    expect(found[1]?.definition.handler).toBeTypeOf("function");
  });

  it("rejects a manifest entry with no route module", async () => {
    const manifest: Manifest = {
      endpoints: [
        {
          id: "getAbsent",
          method: "GET",
          route: "/absent",
          status: 200,
          scopes: [],
          tags: [],
        },
      ],
    };
    await expect(
      loadPreset({ name: PRESET, manifest }, CONSUMER),
    ).rejects.toThrow(InvalidPresetError);
  });
});

describe("stub", () => {
  it("exports the route module of the preset again", () => {
    expect(routeOf(PRESET, "getPing")).toBe("@fixture/preset/routes/getPing");
    expect(stub(PRESET, "getPing")).toBe(
      'export { default } from "@fixture/preset/routes/getPing";\n',
    );
    expect(stubPath(ROOT, "getPing")).toBe(
      join(ROOT, ".apiary", "routes", "getPing.ts"),
    );
  });
});

describe("compose", () => {
  const ping = inheritedOf(make("/ping"), "getPing");
  const item = inheritedOf(make("/items/{id}"), "getItemsById");

  it("puts the endpoints of the presets before those of the source", () => {
    const local = endpointOf(make("/health"), "src/endpoints/health.ts");
    expect(compose([local], [ping, item])).toEqual([ping, item, local]);
  });

  it("drops a preset endpoint that the source replaces by operation id", () => {
    const local = endpointOf(
      make("/elsewhere").withSpec({ operationId: "GetPing" }),
      "src/endpoints/ping.ts",
    );
    expect(compose([local], [ping, item])).toEqual([item, local]);
  });

  it("drops a preset endpoint that the source replaces by method and route shape", () => {
    const local = endpointOf(
      make("/items/{itemId}").withSpec({ operationId: "oneItem" }),
      "src/endpoints/item.ts",
    );
    expect(compose([local], [ping, item])).toEqual([ping, local]);
  });

  it("leaves two presets that share a route for the validation to reject", () => {
    const other = inheritedOf(make("/ping"), "getPing", "@fixture/other");
    const error = thrown(
      () => validateSource(foundOf(compose([], [ping, other])), {}, ROOT),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "@fixture/other (GET /ping): GET /ping is also defined in @fixture/preset (GET /ping)",
      '@fixture/other (GET /ping): the operation id "getPing" is also used by @fixture/preset (GET /ping)',
    ]);
  });
});

describe("generate with a preset", () => {
  it("joins the endpoints, and lists the contracts that the providers fill", async () => {
    const config = await loadConfig(join(CONSUMER, "apiary.config.ts"));
    const kit = await generate(config, { cwd: CONSUMER });
    expect(
      kit.endpoints.map((endpoint) => [endpoint.id, endpoint.preset]),
    ).toEqual([
      ["getHealth", undefined],
      ["getPing", PRESET],
    ]);
    expect(kit.provides).toEqual(["pinger"]);
    expect(kit.presets?.map((preset) => preset.name)).toEqual([PRESET]);
    expect(Object.keys(kit.openapi.paths as object)).toEqual([
      "/health",
      "/ping",
    ]);
    expect(kit.declares).toEqual(["pinger"]);
    expect(manifest(kit)).toMatchObject({
      providers: ["pinger"],
      contracts: ["pinger"],
    });

    expect(providers(kit)).toBe(
      [
        "// Generated by @open-apiary/kit. Do not edit by hand.",
        "",
        'import preset0 from "@fixture/preset/providers";',
        'import provider0 from "../src/providers/pinger";',
        "",
        ...PROVIDER_TYPE,
        "",
        "const providers: readonly Provider[] = [...preset0, provider0];",
        "",
        "export default providers;",
        "",
      ].join("\n"),
    );
    expect(contracts(kit)).toBe(
      [
        "// Generated by @open-apiary/kit. Do not edit by hand.",
        "",
        'export * from "@fixture/preset/contracts";',
        "",
      ].join("\n"),
    );
    expect(inputs(kit)).toEqual({
      index: join(CONSUMER, ".apiary", "index.ts"),
      "routes/getHealth": join(CONSUMER, "src", "endpoints", "health.ts"),
      "routes/getPing": join(CONSUMER, ".apiary", "routes", "getPing.ts"),
      contracts: join(CONSUMER, ".apiary", "contracts.ts"),
      providers: join(CONSUMER, ".apiary", "providers.ts"),
    });
  });

  it("builds an API of presets alone", async () => {
    const kit = await generate({ presets: [PRESET] }, { cwd: BARE });
    expect(kit.endpoints.map((endpoint) => endpoint.id)).toEqual([
      "getHealth",
      "getPing",
    ]);
    expect(kit.endpoints.every((endpoint) => endpoint.preset === PRESET)).toBe(
      true,
    );
    expect(kit.files).toEqual([]);
    expect(kit.provides).toEqual(["pinger"]);
    expect(kit.declares).toEqual(["pinger"]);
    expect(kit.typed).toBeUndefined();
    expect(providers(kit)).toContain(
      "const providers: readonly Provider[] = [...preset0];",
    );
  });

  it("builds from a preset that is a sub-path of a package", async () => {
    const kit = await generate({ presets: [NESTED] }, { cwd: BARE });
    expect(
      kit.endpoints.map((endpoint) => [endpoint.id, endpoint.preset]),
    ).toEqual([
      ["getHealth", NESTED],
      ["getPing", NESTED],
    ]);
    expect(stub(NESTED, "getPing")).toBe(
      'export { default } from "@fixture/preset/nested/api/routes/getPing";\n',
    );
    expect(providers(kit)).toContain(
      'import preset0 from "@fixture/preset/nested/api/providers";',
    );
    expect(contracts(kit)).toContain(
      'export * from "@fixture/preset/nested/api/contracts";',
    );
  });

  it("writes no providers and no contracts module for a build with none", async () => {
    // A source with none of the directories of the layout.
    const kit = await generate(
      { source: "./src/endpoints/users" },
      { cwd: PROJECT },
    );
    expect(kit.endpoints).toEqual([]);
    expect(kit.provides).toBeUndefined();
    expect(kit.declares).toBeUndefined();
    expect(providers(kit)).toBeUndefined();
    expect(contracts(kit)).toBeUndefined();
    expect(manifest(kit)).toEqual({ endpoints: [] });
  });
});

describe("build with a preset", () => {
  beforeAll(async () => {
    await clean();
    await build({ root: CONSUMER });
  }, 60_000);

  it("writes a route module that exports the route module of the preset again", async () => {
    const source = await readFile(join(DIST, "routes", "getPing.mjs"), "utf8");
    expect(source).toContain('from "@fixture/preset/routes/getPing"');
    const module = await load<RouteModule>(join(DIST, "routes", "getPing.mjs"));
    const preset = await load<RouteModule>(
      join(CONSUMER, "node_modules", PRESET, "routes", "getPing.mjs"),
    );
    expect(module.default[DEFINITION].route).toBe("/ping");
    expect(module.default[DEFINITION].handler).toBe(
      preset.default[DEFINITION].handler,
    );
  });

  it("keeps the endpoint of the source over the one of the preset", async () => {
    const { default: bundle } = await load<{ default: Bundle }>(
      join(DIST, "index.mjs"),
    );
    expect(Object.keys(bundle.endpoints)).toEqual(["getHealth", "getPing"]);
    const health = await bundle.endpoints.getHealth!.load();
    expect(health.default[DEFINITION].spec.summary).toBe(
      "Health of the consumer",
    );
  });

  it("ships the provider classes in the bundle: those of the preset, then its own", async () => {
    const { default: bundle } = await load<{ default: Bundle }>(
      join(DIST, "index.mjs"),
    );
    const list = await load<{ default: Bundle["providers"] }>(
      join(DIST, "providers.mjs"),
    );
    expect(
      bundle.providers?.map((provider) => [
        provider.contract.key,
        provider.name,
      ]),
    ).toEqual([
      ["pinger", "EchoPinger"],
      ["pinger", "LoudPinger"],
    ]);
    expect(bundle.contracts).toEqual(["pinger"]);
    expect(list.default).toHaveLength(2);
  });

  it("exports the contracts of the preset from the contracts module", async () => {
    const module = await load<{ Pinger: { key: string } }>(
      join(DIST, "contracts.mjs"),
    );
    expect(module.Pinger.key).toBe("pinger");
  });

  it("lists the providers and the contracts in the manifest", async () => {
    const written = JSON.parse(
      await readFile(join(DIST, "manifest.json"), "utf8"),
    );
    expect(written.providers).toEqual(["pinger"]);
    expect(written.contracts).toEqual(["pinger"]);
    expect(written.endpoints.map((entry: { id: string }) => entry.id)).toEqual([
      "getHealth",
      "getPing",
    ]);
  });
});
