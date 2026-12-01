import type { Found, FoundEndpoint, Identified, KitConfig } from "./types";

import { existsSync, statSync } from "node:fs";
import { isAbsolute, normalize, relative, resolve, sep } from "node:path";

import { operationId, requiresCaller } from "@open-apiary/schema";

import {
  CONTRACTS,
  ENDPOINTS,
  EXCEPTIONS,
  OUT_DIR,
  PROVIDERS,
  SOURCE,
  TYPES,
} from "./constant";
import { InvalidConfigError, InvalidSourceError } from "./error";
import { shape } from "./preset";
import { params } from "./route";
import { record } from "./util";

/** The paths of a config, resolved against the project root. */
export interface ResolvedPaths {
  /** The absolute source directory, when the project has one. */
  source?: string;

  /** The absolute endpoints directory, when the source has one. */
  endpoints?: string;

  /** The absolute providers directory, when the source has one. */
  providers?: string;

  /** The absolute contracts directory, when the source has one. */
  contracts?: string;

  /** The absolute exceptions directory, when the source has one. */
  exceptions?: string;

  /** The absolute types directory, when the source has one. */
  types?: string;

  /** The output directory, normalized and relative to the project root. */
  outDir: string;

  /** The names of the presets, in the order of the config. */
  presets: string[];
}

/** Whether a path is a directory that exists. */
const directory = (path: string): boolean =>
  existsSync(path) && statSync(path).isDirectory();

/**
 * The members that a config had before the layout of the source was fixed,
 * and where the build looks now.
 */
const REMOVED: { readonly [key: string]: string } = {
  contracts: CONTRACTS,
  providers: PROVIDERS,
};

/** Whether a relative path stays inside its base: it is not empty and does not climb out. */
const inside = (rel: string): boolean => {
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
};

/**
 * Checks a config against the rules of the kit and resolves its paths. The
 * source defaults to `./src` and is a directory that exists. A config with
 * presets can have no source directory, unless it names one. The layout
 * under the source is fixed, so the config names no file of it. Each preset
 * is the name of a package, once. The output directory stays inside the
 * project root and is not the root, because a build empties it. A
 * `security` names a scheme that `openapi.components.securitySchemes`
 * declares. `scopes` is a list of names, each once.
 *
 * @param config - The config.
 * @param root - The absolute project root.
 * @throws InvalidConfigError when the config breaks a rule.
 */
export const validateConfig = (
  config: KitConfig,
  root: string,
): ResolvedPaths => {
  const issues: string[] = [];

  const presets: string[] = [];
  if (config.presets !== undefined) {
    if (
      !Array.isArray(config.presets) ||
      !config.presets.every((name) => typeof name === "string" && name !== "")
    ) {
      issues.push("`presets` must be a list of package names");
    } else {
      for (const name of config.presets) {
        if (presets.includes(name)) {
          issues.push(`\`presets\` lists "${name}" twice`);
        } else {
          presets.push(name);
        }
      }
    }
  }

  let source: string | undefined;
  if (config.source !== undefined && typeof config.source !== "string") {
    issues.push("`source` must be the path of a directory");
  } else if (config.source === "") {
    issues.push("`source` is empty");
  } else {
    const path = resolve(root, config.source ?? SOURCE);
    if (directory(path)) {
      source = path;
    } else if (config.source !== undefined) {
      issues.push(`\`source\` is not a directory: ${path}`);
    } else if (presets.length === 0) {
      issues.push(
        `the project has no source directory at ${path}, and the config lists no \`presets\``,
      );
    }
  }

  for (const [key, dir] of Object.entries(REMOVED)) {
    if (key in config) {
      issues.push(
        `\`${key}\` is not a member of the config: the build takes every file under \`${dir}/\` of the source directory`,
      );
    }
  }

  const outDir = normalize(config.outDir ?? OUT_DIR);
  const relOut = relative(root, resolve(root, outDir));
  if (!inside(relOut)) {
    issues.push(
      `\`outDir\` must be inside the project root and not the root itself: ${outDir}`,
    );
  }

  if (config.openapi !== undefined && !record(config.openapi)) {
    issues.push("`openapi` must be an object");
  }

  if (config.security !== undefined) {
    const schemes = config.openapi?.components?.securitySchemes;
    if (typeof config.security !== "string" || config.security === "") {
      issues.push("`security` must be the name of a security scheme");
    } else if (!record(schemes) || !(config.security in schemes)) {
      issues.push(
        `\`security\` names "${config.security}", but \`openapi.components.securitySchemes\` does not declare it`,
      );
    }
  }

  if (config.scopes !== undefined) {
    if (
      !Array.isArray(config.scopes) ||
      !config.scopes.every((scope) => typeof scope === "string" && scope !== "")
    ) {
      issues.push("`scopes` must be a list of scope names");
    } else {
      const seen = new Set<string>();
      for (const scope of config.scopes) {
        if (seen.has(scope)) {
          issues.push(`\`scopes\` lists "${scope}" twice`);
        }
        seen.add(scope);
      }
    }
  }

  if (issues.length > 0) {
    throw new InvalidConfigError(issues);
  }
  const layout: { [name: string]: string } = {};
  for (const name of [ENDPOINTS, PROVIDERS, CONTRACTS, EXCEPTIONS, TYPES]) {
    if (source !== undefined && directory(resolve(source, name))) {
      layout[name] = resolve(source, name);
    }
  }
  return {
    ...(source !== undefined && { source }),
    ...(layout[ENDPOINTS] !== undefined && { endpoints: layout[ENDPOINTS] }),
    ...(layout[PROVIDERS] !== undefined && { providers: layout[PROVIDERS] }),
    ...(layout[CONTRACTS] !== undefined && { contracts: layout[CONTRACTS] }),
    ...(layout[EXCEPTIONS] !== undefined && { exceptions: layout[EXCEPTIONS] }),
    ...(layout[TYPES] !== undefined && { types: layout[TYPES] }),
    outDir: relOut,
    presets,
  };
};

/**
 * Names an endpoint in an issue: the file of an endpoint of the source,
 * relative to the project root, or the package and the route of an endpoint
 * of a preset.
 */
export const whereOf = (endpoint: FoundEndpoint, root: string): string =>
  endpoint.preset === undefined
    ? `${relative(root, endpoint.file)}${endpoint.export === undefined ? "" : ` (\`${endpoint.export}\`)`}`
    : `${endpoint.preset} (${endpoint.definition.method} ${endpoint.definition.route})`;

/** Whether two string lists hold the same members, in any order. */
const same = (a: readonly string[], b: readonly string[]): boolean => {
  return (
    a.length === b.length &&
    [...a].sort().join("\0") === [...b].sort().join("\0")
  );
};

/**
 * An operation id that can name a file. The id of an endpoint is the name of
 * its route module, and the last part of the import specifier of it.
 */
const FILE_SAFE = /^[A-Za-z0-9_-]+$/;

/**
 * Checks what the scan found, and what the presets brought, against the
 * rules of the kit and assigns each endpoint its operation id. The rules
 * are:
 *
 * - Every endpoint has a handler.
 * - No two endpoints share a method and a route. Two routes that differ only
 *   in the name of a parameter count as one.
 * - The `path` validator of an endpoint has one member for each parameter of
 *   the route, and no other.
 * - An operation id has only letters, digits, `_`, and `-`, because it names
 *   the route module of the endpoint.
 * - No two endpoints share an operation id. The case of the letters does not
 *   count, because a file system may ignore it.
 * - An endpoint that requires a caller, with `withAuth` or with scopes,
 *   requires `security` in the config.
 * - Each scope of an endpoint is among the `scopes` of the config, when the
 *   config lists them.
 *
 * @param found - What the scan found under `endpoints/`, with the endpoints of
 * the presets.
 * @param config - The config.
 * @param root - The absolute project root. Issues name files relative to it.
 * @returns The endpoints with their ids, in id order.
 * @throws InvalidSourceError when the source breaks a rule.
 */
export const validateSource = (
  found: Found,
  config: KitConfig,
  root: string,
): Identified[] => {
  const issues: string[] = [];
  const routes = new Map<string, { route: string; where: string }>();
  const ids = new Map<string, string>();
  const identified: Identified[] = [];

  for (const endpoint of found.endpoints) {
    const { definition } = endpoint;
    const where = whereOf(endpoint, root);

    if (definition.handler === undefined) {
      issues.push(`${where}: the endpoint has no handler — call .handle()`);
    }

    const key = `${definition.method} ${shape(definition.route)}`;
    const other = routes.get(key);
    if (other !== undefined) {
      issues.push(
        other.route === definition.route
          ? `${where}: ${definition.method} ${definition.route} is also defined in ${other.where}`
          : `${where}: ${definition.method} ${definition.route} matches the same requests as ${other.route} in ${other.where}`,
      );
    } else {
      routes.set(key, { route: definition.route, where });
    }

    const expected = params(definition.route);
    const actual = Object.keys(definition.input.path?.shape ?? {});
    if (!same(expected, actual)) {
      issues.push(
        `${where}: the route has the parameters [${expected.join(", ")}] but the \`path\` validator has [${actual.join(", ")}]`,
      );
    }

    const id = operationId(definition);
    if (!FILE_SAFE.test(id)) {
      issues.push(
        `${where}: the operation id "${id}" names the route module, so it can only have letters, digits, "_", and "-"`,
      );
    }
    const holder = ids.get(id.toLowerCase());
    if (holder !== undefined) {
      issues.push(
        `${where}: the operation id "${id}" is also used by ${holder}`,
      );
    } else {
      ids.set(id.toLowerCase(), where);
    }

    if (requiresCaller(definition) && config.security === undefined) {
      issues.push(
        definition.scopes.length > 0
          ? `${where}: the endpoint has scopes, but the config sets no \`security\` scheme`
          : `${where}: the endpoint requires a caller, but the config sets no \`security\` scheme`,
      );
    }

    if (config.scopes !== undefined) {
      const unknown = definition.scopes.filter(
        (scope) => !config.scopes?.includes(scope),
      );
      if (unknown.length > 0) {
        issues.push(
          `${where}: the endpoint asks for ${unknown.map((scope) => `"${scope}"`).join(", ")}, but the \`scopes\` of the config ${unknown.length > 1 ? "do not list them" : "does not list it"}`,
        );
      }
    }

    identified.push({ ...endpoint, id });
  }

  if (issues.length > 0) {
    throw new InvalidSourceError(issues);
  }
  return identified.sort((a, b) => a.id.localeCompare(b.id));
};
