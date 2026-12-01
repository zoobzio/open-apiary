import type { Manifest } from "@open-apiary/schema";
import type { FoundEndpoint, Preset } from "./types";

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { DEFINITION, isEndpoint, operationId } from "@open-apiary/schema";
import { createJiti } from "jiti";

import { ENTRY_DIR, MANIFEST, ROUTES } from "./constant";
import { InvalidPresetError } from "./error";
import { record } from "./util";

/**
 * The names of the packages that the `package.json` of a root lists as
 * dependencies or peer dependencies. The bundler leaves those out of the
 * output, so the output imports them at runtime.
 */
const dependenciesOf = (root: string): Set<string> => {
  const names = new Set<string>();
  try {
    const pkg: unknown = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    );
    if (record(pkg)) {
      for (const field of [pkg.dependencies, pkg.peerDependencies]) {
        for (const name of Object.keys(record(field) ? field : {})) {
          names.add(name);
        }
      }
    }
  } catch {
    // A root with no readable `package.json` depends on nothing.
  }
  return names;
};

/**
 * The name of the package of a preset. A preset is a package, as
 * `@acme/auth-api` or `auth-api`, or a sub-path of one, as
 * `@acme/apis/auth`: the name is the first segment, or the first two of a
 * scoped package.
 */
export const packageOf = (preset: string): string =>
  preset
    .split("/")
    .slice(0, preset.startsWith("@") ? 2 : 1)
    .join("/");

/**
 * The key of a file of a preset in the `exports` of its package:
 * `./manifest.json` for a package, `./auth/manifest.json` for its sub-path
 * `auth`.
 */
const exported = (preset: string, file: string): string =>
  `.${preset.slice(packageOf(preset).length)}/${file}`;

/**
 * Whether a value is a manifest: an `endpoints` list of entries with an id,
 * and lists of keys under `providers` and `contracts` when it has them.
 */
const isManifest = (value: unknown): value is Manifest => {
  return (
    record(value) &&
    Array.isArray(value.endpoints) &&
    value.endpoints.every(
      (entry) => record(entry) && typeof entry.id === "string",
    ) &&
    (value.providers === undefined || Array.isArray(value.providers)) &&
    (value.contracts === undefined || Array.isArray(value.contracts)) &&
    (value.exceptions === undefined || Array.isArray(value.exceptions))
  );
};

/**
 * Reads the manifest of each preset of a config. A preset is a package that
 * `apiary build` wrote, or a sub-path of a package that holds such a build.
 * The function resolves its `manifest.json` from the project root, so the
 * package lists the file in its `exports`.
 *
 * @param names - The names of the presets, in the order of the config.
 * @param root - The absolute project root.
 * @throws InvalidPresetError when the project does not depend on a preset,
 * or when its manifest does not resolve or is not a manifest.
 */
export const readPresets = (
  names: readonly string[],
  root: string,
): Preset[] => {
  if (names.length === 0) {
    return [];
  }
  const dependencies = dependenciesOf(root);
  const require = createRequire(join(root, "package.json"));
  return names.map((name) => {
    const pkg = packageOf(name);
    if (!dependencies.has(pkg)) {
      throw new InvalidPresetError(
        name,
        `is not a dependency of the project — list ${pkg === name ? "it" : `"${pkg}"`} under \`dependencies\` or \`peerDependencies\`, since the output imports it`,
      );
    }
    let manifest: unknown;
    try {
      manifest = JSON.parse(
        readFileSync(require.resolve(`${name}/${MANIFEST}`), "utf8"),
      );
    } catch (cause) {
      throw new InvalidPresetError(
        name,
        `has no \`${MANIFEST}\` that resolves from ${root} — run \`apiary build\` in the package, and list \`${exported(name, MANIFEST)}\` in its \`exports\``,
        { cause },
      );
    }
    if (!isManifest(manifest)) {
      throw new InvalidPresetError(
        name,
        `has a \`${MANIFEST}\` that is not a manifest`,
      );
    }
    return { name, manifest };
  });
};

/** The import specifier of a route module of a preset. */
export const routeOf = (preset: string, id: string): string =>
  `${preset}/${ROUTES}/${id}`;

/**
 * The path of the stub of an endpoint of a preset. The build writes the
 * stub there, and the bundler takes it as the source file of the endpoint.
 */
export const stubPath = (root: string, id: string): string =>
  join(root, ENTRY_DIR, ROUTES, `${id}.ts`);

/**
 * Makes the source of the stub of an endpoint of a preset: a module that
 * exports the route module of the preset again. The preset stays outside
 * the output, so the output and every other consumer of the preset share
 * one copy of its code.
 */
export const stub = (preset: string, id: string): string =>
  `export { default } from ${JSON.stringify(routeOf(preset, id))};\n`;

/**
 * Imports each route module of a preset and returns its endpoints, as the
 * scan returns those of the source. The file of each one is the path of its
 * stub.
 *
 * @param preset - The preset.
 * @param root - The absolute project root. The route modules resolve from
 * it.
 * @throws InvalidPresetError when a route module does not load, or when its
 * default export is not the endpoint that the manifest lists.
 */
export const loadPreset = async (
  preset: Preset,
  root: string,
): Promise<FoundEndpoint[]> => {
  const jiti = createJiti(pathToFileURL(join(root, "package.json")).href, {
    moduleCache: false,
  });
  const found: FoundEndpoint[] = [];
  for (const { id } of preset.manifest.endpoints) {
    let value: unknown;
    try {
      value = await jiti.import<unknown>(routeOf(preset.name, id), {
        default: true,
      });
    } catch (cause) {
      throw new InvalidPresetError(
        preset.name,
        `has no route module for "${id}" that loads — list \`${exported(preset.name, `${ROUTES}/*`)}\` in its \`exports\``,
        { cause },
      );
    }
    if (!isEndpoint(value) || operationId(value[DEFINITION]) !== id) {
      throw new InvalidPresetError(
        preset.name,
        `has a route module for "${id}" whose default export is not that endpoint`,
      );
    }
    found.push({
      file: stubPath(root, id),
      definition: value[DEFINITION],
      preset: preset.name,
    });
  }
  return found;
};

/**
 * The shape of a route: the route with the name of each parameter removed.
 * `/users/{id}` and `/users/{userId}` have one shape, and a router cannot
 * tell them apart.
 */
export const shape = (route: string): string =>
  route
    .split("/")
    .map((segment) => (/^\{[^{}/]+\}$/.test(segment) ? "{}" : segment))
    .join("/");

/**
 * Joins the endpoints of the source with those of the presets. An endpoint
 * of the source replaces an endpoint of a preset with the same operation
 * id, or with the same method and route shape, so the result has no such
 * preset endpoint. The endpoints of the presets come first.
 *
 * @param local - The endpoints of the source.
 * @param inherited - The endpoints of the presets.
 */
export const compose = (
  local: readonly FoundEndpoint[],
  inherited: readonly FoundEndpoint[],
): FoundEndpoint[] => {
  const ids = new Set<string>();
  const routes = new Set<string>();
  for (const { definition } of local) {
    ids.add(operationId(definition).toLowerCase());
    routes.add(`${definition.method} ${shape(definition.route)}`);
  }
  const kept = inherited.filter(
    ({ definition }) =>
      !ids.has(operationId(definition).toLowerCase()) &&
      !routes.has(`${definition.method} ${shape(definition.route)}`),
  );
  return [...kept, ...local];
};
