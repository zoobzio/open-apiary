import type { Kit } from "./types";

import { join } from "node:path";

import { build as obuild } from "obuild";

import { CONTRACTS, EXCEPTIONS, PROVIDERS, TYPES } from "./constant";
import {
  contractsPath,
  exceptionsPath,
  entryPath,
  routeFile,
  routeName,
  providersPath,
  typesPath,
} from "./emit";

/**
 * The inputs of the bundler, by output name. `index` is the entry module.
 * `routes/<id>` is the source file of one endpoint, or the stub of an
 * endpoint that is a named export or that comes from a preset. `contracts`, `providers`, `exceptions`, and `types` are the
 * generated modules of each.
 */
export const inputs = (kit: Kit): { [name: string]: string } => {
  const map: { [name: string]: string } = {
    index: join(kit.root, entryPath()),
  };
  for (const endpoint of kit.endpoints) {
    map[routeName(endpoint.id)] = routeFile(kit.root, endpoint);
  }
  if (kit.declares !== undefined) {
    map[CONTRACTS] = join(kit.root, contractsPath());
  }
  if (kit.provides !== undefined) {
    map[PROVIDERS] = join(kit.root, providersPath());
  }
  if (kit.raises !== undefined) {
    map[EXCEPTIONS] = join(kit.root, exceptionsPath());
  }
  if (kit.typed === true) {
    map[TYPES] = join(kit.root, typesPath());
  }
  return map;
};

/**
 * Bundles a build with obuild, which runs rolldown. The inputs are the entry
 * module and the source file of each endpoint, so the output has:
 *
 * - `index.mjs`, the bundle. It holds the data of each endpoint and one
 *   dynamic import for each route module.
 * - `routes/<id>.mjs`, one module for each endpoint. Its default export is
 *   the endpoint.
 * - `contracts.mjs`, the contracts of the providers, when the source or a
 *   preset has some. A later layer imports them to fill or to resolve one.
 * - `providers.mjs`, the list of the provider classes, when the source or a
 *   preset has some. The bundle imports it.
 * - `exceptions.mjs`, the exception classes, when the source or a preset has
 *   some. A later layer imports them to throw or to declare one.
 * - `types.mjs`, an empty module beside `types.d.mts`, when the source or a
 *   preset has types.
 * - `_chunks/*.mjs`, the code that two or more route modules import, such
 *   as a source file that exports two endpoints. The
 *   bundler writes each shared module once, so the route modules that import
 *   it share one instance at runtime.
 *
 * Each module has a declaration beside it. The dependencies of the
 * `package.json` of the project stay external, so the output imports
 * `open-apiary` and `zod` at runtime. So does each preset: a route module of
 * a preset is one line that exports the route module of its package again.
 * Every other import is bundled.
 *
 * @param kit - The validated build.
 */
export const bundle = async (kit: Kit): Promise<void> => {
  await obuild({
    cwd: kit.root,
    entries: [
      {
        type: "bundle",
        input: entryPath(),
        outDir: kit.outDir,
        dts: true,
        license: false,
      },
    ],
    hooks: {
      // obuild names an output after the path of its input. The hook sets
      // the inputs by name, so the outputs are `index.mjs` and
      // `routes/<id>.mjs`, whatever the layout of the source.
      rolldownConfig: (config) => {
        config.input = inputs(kit);
        // A preset is a dependency already. The rule holds for a build
        // that a caller made with no `package.json` to say so.
        const presets = (kit.presets ?? []).flatMap(({ name }) => [
          name,
          new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`),
        ]);
        const external = config.external;
        if (presets.length > 0 && Array.isArray(external)) {
          config.external = [...external, ...presets];
        }
      },
    },
  });
};
