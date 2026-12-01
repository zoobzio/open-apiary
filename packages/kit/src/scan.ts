import type {
  Found,
  FoundContracts,
  FoundExceptions,
  FoundProvider,
} from "./types";

import { readdir } from "node:fs/promises";
import { extname, join, relative } from "node:path";

import {
  isContract,
  isEndpoint,
  isExceptionClass,
  isProvider,
  DEFINITION,
} from "@open-apiary/schema";
import { createJiti } from "jiti";

import { EXTENSIONS } from "./constant";
import { InvalidSourceError } from "./error";
import { checkException } from "./openapi";
import { record } from "./util";

/** A file name of a test: `users.test.ts`, `users.spec.mjs`. */
const TEST = /\.(test|spec)\.[^.]+$/;

/**
 * Whether a file name is a source file: a known extension, and not a
 * declaration or a test.
 */
const isSource = (name: string): boolean => {
  if (name.endsWith(".d.ts") || name.endsWith(".d.mts") || TEST.test(name)) {
    return false;
  }
  return (EXTENSIONS as readonly string[]).includes(extname(name));
};

/**
 * Lists the source files under a directory, at every depth, in path order.
 * The walk skips `node_modules`, every entry whose name starts with a dot or
 * with `_`, and every test file: `*.test.*` and `*.spec.*`. A helper or a
 * test can so sit beside the files that the build takes.
 *
 * @param dir - The absolute directory.
 */
export const walk = async (dir: string): Promise<string[]> => {
  const files: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (
      entry.name.startsWith(".") ||
      entry.name.startsWith("_") ||
      entry.name === "node_modules"
    ) {
      continue;
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(path)));
    } else if (entry.isFile() && isSource(entry.name)) {
      files.push(path);
    }
  }
  return files;
};

/** Makes the importer of the scans. A TypeScript file needs no build. */
const importer = () => createJiti(import.meta.url, { moduleCache: false });

/**
 * Imports every file under the endpoints directory. Each endpoint that a
 * file exports is found, whether it is the default export or a named one,
 * so one file can hold several. An export that is no endpoint, such as a
 * validator that the endpoints share, is left alone, except the default
 * one. An endpoint with two names counts once, and as the default export
 * when that is one of them. An error that a file throws while it runs
 * reaches the caller.
 *
 * @param dir - The absolute endpoints directory.
 * @param root - The absolute project root. Issues name files relative to it.
 * @throws InvalidSourceError when a file exports no endpoint, or when its
 * default export is not one. The error lists every such file.
 */
export const scan = async (dir: string, root: string = dir): Promise<Found> => {
  const jiti = importer();
  const found: Found = { endpoints: [], files: [] };
  const issues: string[] = [];
  for (const file of await walk(dir)) {
    found.files.push(file);
    const where = relative(root, file);
    const module = await jiti.import<unknown>(file);
    const exports = record(module) ? module : {};
    // The default export comes first, so it is the one that an endpoint
    // with two names keeps.
    const names = Object.keys(exports).sort(
      (a, b) =>
        Number(b === "default") - Number(a === "default") || a.localeCompare(b),
    );
    const seen = new Set<unknown>();
    for (const name of names) {
      const value = exports[name];
      if (!isEndpoint(value)) {
        if (name === "default") {
          issues.push(
            `${where}: the default export is not an endpoint — export one, or start the name of a helper with "_"`,
          );
        }
        continue;
      }
      if (seen.has(value)) {
        continue;
      }
      seen.add(value);
      found.endpoints.push({
        file,
        definition: value[DEFINITION],
        ...(name !== "default" && { export: name }),
      });
    }
    if (seen.size === 0 && !("default" in exports)) {
      issues.push(
        `${where}: the file exports no endpoint — export one, by default or by name, or start the name of a helper with "_"`,
      );
    }
  }
  if (issues.length > 0) {
    throw new InvalidSourceError(issues);
  }
  return found;
};

/**
 * Imports every file under the providers directory. The default export of
 * each one is a provider: a class whose static `contract` is the contract
 * that it fills.
 *
 * @param dir - The absolute providers directory.
 * @param root - The absolute project root. Issues name files relative to it.
 * @returns The providers, in path order.
 * @throws InvalidSourceError when the default export of a file is not a
 * provider, or when two files fill one contract.
 */
export const scanProviders = async (
  dir: string,
  root: string = dir,
): Promise<FoundProvider[]> => {
  const jiti = importer();
  const found: FoundProvider[] = [];
  const holders = new Map<string, string>();
  const issues: string[] = [];
  for (const file of await walk(dir)) {
    const where = relative(root, file);
    const value = await jiti.import<unknown>(file, { default: true });
    if (!isProvider(value)) {
      issues.push(
        `${where}: the default export is not a provider — export a class with \`static readonly contract\`, or start the name of a helper with "_"`,
      );
      continue;
    }
    const { key } = value.contract;
    const holder = holders.get(key);
    if (holder !== undefined) {
      issues.push(
        `${where}: the contract "${key}" is also filled by ${holder}`,
      );
      continue;
    }
    holders.set(key, where);
    found.push({ file, key });
  }
  if (issues.length > 0) {
    throw new InvalidSourceError(issues);
  }
  return found;
};

/**
 * Imports every file under the contracts directory and reads the contracts
 * that each one exports. The build exports every export of every file from
 * one module, so a name is exported once.
 *
 * @param dir - The absolute contracts directory.
 * @param root - The absolute project root. Issues name files relative to it.
 * @throws InvalidSourceError when a file exports no contract, exports one
 * by default, or shares the name of an export or the key of a contract with
 * another file.
 */
export const scanContracts = async (
  dir: string,
  root: string = dir,
): Promise<FoundContracts> => {
  const jiti = importer();
  const files = await walk(dir);
  const names = new Map<string, string>();
  const keys = new Map<string, string>();
  const issues: string[] = [];
  for (const file of files) {
    const where = relative(root, file);
    const module = await jiti.import<unknown>(file);
    let count = 0;
    for (const [name, value] of Object.entries(record(module) ? module : {})) {
      if (name === "default") {
        if (isContract(value)) {
          issues.push(
            `${where}: the contract "${value.key}" is the default export — export it by name, since a consumer imports it by name`,
          );
        }
        continue;
      }
      const other = names.get(name);
      if (other !== undefined) {
        issues.push(`${where}: the export \`${name}\` is also in ${other}`);
      } else {
        names.set(name, where);
      }
      if (!isContract(value)) {
        continue;
      }
      count += 1;
      const holder = keys.get(value.key);
      if (holder !== undefined && holder !== where) {
        issues.push(
          `${where}: the contract key "${value.key}" is also used in ${holder}`,
        );
      } else {
        keys.set(value.key, where);
      }
    }
    if (count === 0) {
      issues.push(
        `${where}: the file exports no contract — export \`apiary.contract()\` by name, or start the name of a helper with "_"`,
      );
    }
  }
  if (issues.length > 0) {
    throw new InvalidSourceError(issues);
  }
  return { files, keys: [...keys.keys()].sort() };
};

/**
 * Imports every file under the exceptions directory and reads the exception
 * classes that each one exports: what `apiary.exception` makes, or a subclass
 * of it. The build exports every export of every file from one module, so
 * a name is exported once. Each class is checked here, whether an endpoint
 * declares it or not.
 *
 * @param dir - The absolute exceptions directory.
 * @param root - The absolute project root. Issues name files relative to it.
 * @throws InvalidSourceError when a file exports no exception class, exports
 * one by default, shares the name of an export or the code of an exception
 * with another file, or exports a class that breaks a rule of
 * `apiary.exception`.
 */
export const scanExceptions = async (
  dir: string,
  root: string = dir,
): Promise<FoundExceptions> => {
  const jiti = importer();
  const files = await walk(dir);
  const names = new Map<string, string>();
  const codes = new Map<string, string>();
  const issues: string[] = [];
  for (const file of files) {
    const where = relative(root, file);
    const module = await jiti.import<unknown>(file);
    let count = 0;
    for (const [name, value] of Object.entries(record(module) ? module : {})) {
      if (name === "default") {
        if (isExceptionClass(value)) {
          issues.push(
            `${where}: the exception "${value.code}" is the default export — export it by name, since an endpoint imports it by name`,
          );
        }
        continue;
      }
      const other = names.get(name);
      if (other !== undefined) {
        issues.push(`${where}: the export \`${name}\` is also in ${other}`);
      } else {
        names.set(name, where);
      }
      if (!isExceptionClass(value)) {
        continue;
      }
      count += 1;
      try {
        checkException(value);
      } catch (error) {
        issues.push(`${where}: ${(error as Error).message}`);
        continue;
      }
      const holder = codes.get(value.code);
      if (holder !== undefined) {
        issues.push(
          `${where}: the exception code "${value.code}" is also used in ${holder}`,
        );
      } else {
        codes.set(value.code, where);
      }
    }
    if (count === 0) {
      issues.push(
        `${where}: the file exports no exception — export a class that extends \`apiary.exception()\` by name, or start the name of a helper with "_"`,
      );
    }
  }
  if (issues.length > 0) {
    throw new InvalidSourceError(issues);
  }
  return { files, codes: [...codes.keys()].sort() };
};
