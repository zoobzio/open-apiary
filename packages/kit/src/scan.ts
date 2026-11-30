import type { Found } from "./types";

import { readdir } from "node:fs/promises";
import { extname, join } from "node:path";

import {
  isEndpoint,
  isServices,
  DEFINITION,
  SERVICES,
} from "@open-apiary/schema";
import { createJiti } from "jiti";

import { EXTENSIONS } from "./constant";
import { InvalidSourceError } from "./error";

/** Whether a file name is a source file: a known extension, and not a declaration. */
const isSource = (name: string): boolean => {
  if (name.endsWith(".d.ts") || name.endsWith(".d.mts")) {
    return false;
  }
  return (EXTENSIONS as readonly string[]).includes(extname(name));
};

/**
 * Lists the source files under a directory, at every depth, in path order.
 * The walk skips `node_modules` and every entry whose name starts with a dot.
 *
 * @param dir - The absolute directory.
 */
export const walk = async (dir: string): Promise<string[]> => {
  const files: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") {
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

/**
 * Imports every source file under a directory and keeps the default exports
 * that are endpoints. Every other file is ignored. The function imports
 * through jiti, so a TypeScript file needs no build. An error that a file
 * throws while it runs reaches the caller.
 *
 * @param source - The absolute source directory.
 */
export const scan = async (source: string): Promise<Found> => {
  const jiti = createJiti(import.meta.url, { moduleCache: false });
  const found: Found = { endpoints: [], files: [] };
  for (const file of await walk(source)) {
    found.files.push(file);
    const value = await jiti.import<unknown>(file, { default: true });
    if (isEndpoint(value)) {
      found.endpoints.push({ file, definition: value[DEFINITION] });
    }
  }
  return found;
};

/**
 * Imports the services file of a config and returns the key of each
 * contract that its set fills, in the order of the bindings.
 *
 * @param file - The absolute services file.
 * @throws InvalidSourceError when the default export of the file is not a
 * set that `apiary.services()` made.
 */
export const scanServices = async (file: string): Promise<string[]> => {
  const jiti = createJiti(import.meta.url, { moduleCache: false });
  const value = await jiti.import<unknown>(file, { default: true });
  if (!isServices(value)) {
    throw new InvalidSourceError([
      `${file}: the services file has no set of services as its default export — export \`apiary.services()\``,
    ]);
  }
  return value[SERVICES].map((binding) => binding.contract.key);
};
