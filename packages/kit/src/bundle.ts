import type { Kit } from "./types";

import { join } from "node:path";

import { build as obuild } from "obuild";

import { CONTRACTS } from "./constant";
import { entryPath, routeName } from "./emit";

/**
 * The inputs of the bundler, by output name. `index` is the entry module.
 * `routes/<id>` is the source file of one endpoint. `contracts` is the
 * contracts file, when the config names one.
 */
export const inputs = (kit: Kit): { [name: string]: string } => {
  const map: { [name: string]: string } = {
    index: join(kit.root, entryPath()),
  };
  for (const endpoint of kit.endpoints) {
    map[routeName(endpoint.id)] = endpoint.file;
  }
  if (kit.contracts !== undefined) {
    map[CONTRACTS] = kit.contracts;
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
 * - `contracts.mjs`, the contracts of the services, when the config names a
 *   contracts file. A server imports it to register its service classes.
 * - `_chunks/*.mjs`, the code that two or more route modules import. The
 *   bundler writes each shared module once, so the route modules that import
 *   it share one instance at runtime.
 *
 * Each module has a declaration beside it. The dependencies of the
 * `package.json` of the project stay external, so the output imports
 * `open-apiary` and `zod` at runtime. Every other import is bundled.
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
      },
    },
  });
};
