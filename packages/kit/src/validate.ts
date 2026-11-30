import type { Found, Identified, KitConfig } from "./types";

import { existsSync, statSync } from "node:fs";
import { isAbsolute, normalize, relative, resolve, sep } from "node:path";

import { operationId } from "@open-apiary/schema";

import { OUT_DIR } from "./constant";
import { InvalidConfigError, InvalidSourceError } from "./error";
import { params } from "./route";
import { record } from "./util";

/** The paths of a config, resolved against the project root. */
export interface ResolvedPaths {
  /** The absolute source directory. */
  source: string;

  /** The output directory, normalized and relative to the project root. */
  outDir: string;

  /** The absolute contracts file, when the config names one. */
  contracts?: string;
}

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
 * source is a directory that exists. The output directory stays inside the
 * project root and is not the root, because a build empties it. A `security`
 * names a scheme that `openapi.components.securitySchemes` declares. A
 * `contracts` is a file that exists.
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

  const source = resolve(root, config.source);
  if (config.source === "") {
    issues.push("`source` is empty");
  } else if (!existsSync(source) || !statSync(source).isDirectory()) {
    issues.push(`\`source\` is not a directory: ${source}`);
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

  let contracts: string | undefined;
  if (config.contracts !== undefined) {
    if (typeof config.contracts !== "string" || config.contracts === "") {
      issues.push("`contracts` must be the path of a file");
    } else {
      contracts = resolve(root, config.contracts);
      if (!existsSync(contracts) || !statSync(contracts).isFile()) {
        issues.push(`\`contracts\` is not a file: ${contracts}`);
      }
    }
  }

  if (issues.length > 0) {
    throw new InvalidConfigError(issues);
  }
  return {
    source,
    outDir: relOut,
    ...(contracts !== undefined && { contracts }),
  };
};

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
 * The shape of a route: the route with the name of each parameter removed.
 * `/users/{id}` and `/users/{userId}` have one shape, and a router cannot
 * tell them apart.
 */
const shape = (route: string): string =>
  route
    .split("/")
    .map((segment) => (/^\{[^{}/]+\}$/.test(segment) ? "{}" : segment))
    .join("/");

/**
 * Checks what the scan found against the rules of the kit and assigns each
 * endpoint its operation id. The rules are:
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
 * - An endpoint with scopes requires `security` in the config.
 *
 * @param found - What the scan found.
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
  const at = (file: string): string => relative(root, file);

  const routes = new Map<string, { route: string; where: string }>();
  const ids = new Map<string, string>();
  const identified: Identified[] = [];

  for (const endpoint of found.endpoints) {
    const { file, definition } = endpoint;
    const where = at(file);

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

    if (definition.scopes.length > 0 && config.security === undefined) {
      issues.push(
        `${where}: the endpoint has scopes, but the config sets no \`security\` scheme`,
      );
    }

    identified.push({ ...endpoint, id });
  }

  if (issues.length > 0) {
    throw new InvalidSourceError(issues);
  }
  return identified.sort((a, b) => a.id.localeCompare(b.id));
};
