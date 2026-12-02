import type { Kit } from "./types";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CONTRACTS,
  EXCEPTIONS,
  MANIFEST,
  OPENAPI,
  OPENAPI_TYPES,
  ROUTES,
  PROVIDERS,
  TYPES,
} from "./constant";
import { InvalidPackageError } from "./error";
import { record } from "./util";

/** The entry of `exports` for a module of the output, with its declaration. */
const moduleOf = (out: string, name: string) => ({
  types: `${out}/${name}.d.mts`,
  import: `${out}/${name}.mjs`,
});

/**
 * The `exports` of the `package.json` of a build: one entry for each file
 * that the build writes and a consumer imports. The bundle is `.`, a route
 * module is `./routes/<id>`, and the contracts, the providers, the exceptions, and the
 * types are there when the build has them. `./openapi.json` is the document,
 * and `./openapi` is its types, which have no module.
 *
 * @param kit - The validated build.
 */
export const exportsOf = (kit: Kit): Record<string, unknown> => {
  const out = `./${kit.outDir.split("\\").join("/")}`;
  return {
    ".": moduleOf(out, "index"),
    [`./${ROUTES}/*`]: moduleOf(out, `${ROUTES}/*`),
    ...(kit.declares !== undefined && {
      [`./${CONTRACTS}`]: moduleOf(out, CONTRACTS),
    }),
    ...(kit.provides !== undefined && {
      [`./${PROVIDERS}`]: moduleOf(out, PROVIDERS),
    }),
    ...(kit.raises !== undefined && {
      [`./${EXCEPTIONS}`]: moduleOf(out, EXCEPTIONS),
    }),
    ...(kit.typed === true && { [`./${TYPES}`]: moduleOf(out, TYPES) }),
    [`./${MANIFEST}`]: `${out}/${MANIFEST}`,
    [`./${OPENAPI}`]: `${out}/${OPENAPI}`,
    [`./${OPENAPI_TYPES}`]: { types: `${out}/${OPENAPI_TYPES}.d.ts` },
  };
};

/** Every file that a value of `exports` points at, at every depth. */
const targets = (value: unknown): string[] => {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(targets);
  }
  return record(value) ? Object.values(value).flatMap(targets) : [];
};

/**
 * Checks that the `package.json` of the project exports every file that the
 * build writes. The check reads where each entry points, and not its key,
 * so a package that holds several builds can export each one under a
 * sub-path. A root with no readable `package.json` passes: it is no package.
 *
 * @param kit - The validated build.
 * @throws InvalidPackageError when no entry of `exports` points at a file
 * of the build. The error holds the entries to set.
 */
export const checkExports = (kit: Kit): void => {
  let pkg: unknown;
  try {
    pkg = JSON.parse(readFileSync(join(kit.root, "package.json"), "utf8"));
  } catch {
    return;
  }
  if (!record(pkg)) {
    return;
  }
  const expected = exportsOf(kit);
  const present = new Set(targets(pkg.exports));
  const missing = targets(expected).filter((file) => !present.has(file));
  if (missing.length > 0) {
    throw new InvalidPackageError(missing, expected);
  }
};
