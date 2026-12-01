import type { Bundle, RouteModule } from "@open-apiary/schema";

import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEFINITION, isEndpoint } from "@open-apiary/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { build, generate } from "../src/build";
import { inputs } from "../src/bundle";
import { entry, named, routeFile } from "../src/emit";
import { scan } from "../src/scan";
import { validateSource } from "../src/validate";
import { FIXTURES } from "./helpers";

/** The root of the fixture whose files export endpoints by name. */
const GROUPED = fileURLToPath(new URL("grouped", FIXTURES));

/** Its endpoints directory, and the file that exports three endpoints. */
const ENDPOINTS = join(GROUPED, "src", "endpoints");
const NOTES = join(ENDPOINTS, "notes.ts");

/** Its output directory. */
const DIST = join(GROUPED, ".dist");

/** Imports a module fresh: the query defeats the module cache. */
const load = async <T>(path: string): Promise<T> =>
  import(`${pathToFileURL(path).href}?t=${Date.now()}`);

/** Removes what a build wrote. */
const clean = async (): Promise<void> => {
  await rm(DIST, { recursive: true, force: true });
  await rm(join(GROUPED, ".apiary"), { recursive: true, force: true });
};

describe("scan", () => {
  it("takes the default export and each named export that is an endpoint, once", async () => {
    const found = await scan(ENDPOINTS, GROUPED);
    expect(
      found.endpoints.map((endpoint) => [
        endpoint.file,
        endpoint.export,
        `${endpoint.definition.method} ${endpoint.definition.route}`,
      ]),
    ).toEqual([
      [NOTES, undefined, "GET /notes"],
      [NOTES, "addNote", "POST /notes"],
      [NOTES, "getNote", "GET /notes/{id}"],
      [join(ENDPOINTS, "ping.ts"), "ping", "GET /ping"],
    ]);
    expect(found.files).toEqual([NOTES, join(ENDPOINTS, "ping.ts")]);
  });
});

describe("validateSource", () => {
  it("names the export of an endpoint in an issue", async () => {
    const found = await scan(ENDPOINTS, GROUPED);
    const twice = {
      ...found,
      endpoints: [...found.endpoints, found.endpoints[3]!],
    };
    expect(() => validateSource(twice, {}, GROUPED)).toThrow(
      `${join("src", "endpoints", "ping.ts")} (\`ping\`): GET /ping is also defined in ${join("src", "endpoints", "ping.ts")} (\`ping\`)`,
    );
  });
});

describe("generate", () => {
  it("gives a named export a stub, and a default export its source file", async () => {
    const kit = await generate({}, { cwd: GROUPED });
    const stub = (id: string) => join(GROUPED, ".apiary", "routes", `${id}.ts`);
    expect(inputs(kit)).toEqual({
      index: join(GROUPED, ".apiary", "index.ts"),
      "routes/getNotes": NOTES,
      "routes/getNotesById": stub("getNotesById"),
      "routes/getPing": stub("getPing"),
      "routes/postNotes": stub("postNotes"),
    });
    const [list, one] = kit.endpoints;
    expect(routeFile(GROUPED, list!)).toBe(NOTES);
    expect(named(GROUPED, list!)).toBeUndefined();
    expect(named(GROUPED, one!)).toBe(
      'export { getNote as default } from "../../src/endpoints/notes";\n',
    );
    const source = entry(kit);
    expect(source).toContain('load: () => import("../src/endpoints/notes"),');
    expect(source).toContain('load: () => import("./routes/getNotesById"),');
  });

  it("quotes a name that is no identifier", async () => {
    const kit = await generate({}, { cwd: GROUPED });
    expect(named(GROUPED, { ...kit.endpoints[1]!, export: "get-note" })).toBe(
      'export { "get-note" as default } from "../../src/endpoints/notes";\n',
    );
  });
});

describe("build", () => {
  beforeAll(async () => {
    await clean();
    await build({ root: GROUPED });
  });
  afterAll(clean);

  it("writes one route module for each endpoint, whose default export is the endpoint", async () => {
    const { default: bundle } = await load<{ default: Bundle }>(
      join(DIST, "index.mjs"),
    );
    expect(Object.keys(bundle.endpoints)).toEqual([
      "getNotes",
      "getNotesById",
      "getPing",
      "postNotes",
    ]);
    for (const [id, item] of Object.entries(bundle.endpoints)) {
      const module = await item.load();
      expect(isEndpoint(module.default)).toBe(true);
      expect(module.default[DEFINITION].route).toBe(item.route);
      const route = await load<RouteModule>(join(DIST, "routes", `${id}.mjs`));
      expect(route.default).toBe(module.default);
    }
  });

  it("types each route module as its endpoint", async () => {
    const declaration = await readFile(
      join(DIST, "routes", "getNotesById.d.mts"),
      "utf8",
    );
    expect(declaration).toContain("as default");
  });
});
