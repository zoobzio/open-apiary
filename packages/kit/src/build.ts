import type {
  BuildOptions,
  Found,
  GenerateOptions,
  Kit,
  KitConfig,
  Output,
} from "./types";

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { bundle } from "./bundle";
import { ENTRY_DIR, FILENAME, MANIFEST, OPENAPI } from "./constant";
import {
  contracts as contractsModule,
  contractsPath,
  entry,
  entryPath,
  manifest,
  services as servicesModule,
  servicesPath,
} from "./emit";
import { loadConfig } from "./load";
import { derive } from "./openapi";
import { compose, loadPreset, readPresets, stub } from "./preset";
import { scan, scanServices } from "./scan";
import { json, record } from "./util";
import { validateConfig, validateSource } from "./validate";

/** Types an `apiary.config.ts`. The function returns the config that it receives. */
export const defineConfig = (config: KitConfig): KitConfig => config;

/**
 * Reads the name and the version of the `package.json` of a root. Returns
 * an empty identity when the file is missing or unreadable.
 */
const identity = async (
  root: string,
): Promise<{ name?: string; version?: string }> => {
  try {
    const pkg: unknown = JSON.parse(
      await readFile(join(root, "package.json"), "utf8"),
    );
    if (!record(pkg)) {
      return {};
    }
    return {
      ...(typeof pkg.name === "string" && { name: pkg.name }),
      ...(typeof pkg.version === "string" && { version: pkg.version }),
    };
  } catch {
    return {};
  }
};

/**
 * Validates a config, scans its source, loads its presets, and derives the
 * OpenAPI document. The function writes nothing. {@link build} takes the result to the
 * bundler. A consumer that wants the endpoints or the document without a
 * bundle, such as a framework module, calls this one.
 *
 * @param config - The kit config.
 * @param options - The project root and the identity of the project.
 * @throws InvalidConfigError when the config breaks a rule. The function
 * throws before it reads a file.
 * @throws InvalidPresetError when a preset cannot join the build.
 * @throws InvalidSourceError when the source breaks a rule.
 */
export const generate = async (
  config: KitConfig,
  options: GenerateOptions = {},
): Promise<Kit> => {
  const root = resolve(options.cwd ?? process.cwd());
  const paths = validateConfig(config, root);
  const { source, outDir, contracts, services } = paths;
  const presets = readPresets(paths.presets, root);

  const found: Found =
    source === undefined ? { endpoints: [], files: [] } : await scan(source);
  const inherited = [];
  for (const preset of presets) {
    inherited.push(...(await loadPreset(preset, root)));
  }
  const endpoints = validateSource(
    { ...found, endpoints: compose(found.endpoints, inherited) },
    config,
    root,
  );
  const openapi = derive(endpoints, config, options, root);

  const keys = new Set(
    presets.flatMap(({ manifest }) => manifest.services ?? []),
  );
  for (const key of services === undefined
    ? []
    : await scanServices(services)) {
    keys.add(key);
  }
  const provided =
    services !== undefined ||
    presets.some(({ manifest }) => manifest.services !== undefined);

  return {
    endpoints,
    openapi,
    root,
    outDir,
    files: found.files,
    ...(contracts !== undefined && { contracts }),
    ...(services !== undefined && { services }),
    ...(presets.length > 0 && { presets }),
    ...(provided && { provides: [...keys].sort() }),
  };
};

/** Writes a generated module, and makes its directory first. */
const write = async (file: string, source: string): Promise<void> => {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, source);
};

/** Lists the files under a directory, at every depth, relative to it. */
const list = async (dir: string, base = dir): Promise<string[]> => {
  const files: string[] = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) {
      files.push(...(await list(path, base)));
    } else {
      files.push(relative(base, path));
    }
  }
  return files.sort();
};

/**
 * Runs the whole build. The function loads the config, generates the kit,
 * empties the output directory, writes the entry module and the stub of each
 * endpoint of a preset, bundles them and the route modules, and writes the
 * manifest and the OpenAPI document beside them. The CLI runs this function.
 *
 * @param options - The root and the config path.
 */
export const build = async (options: BuildOptions = {}): Promise<Output> => {
  const root = resolve(options.root ?? process.cwd());
  const config = await loadConfig(resolve(root, options.config ?? FILENAME));
  const kit = await generate(config, { cwd: root, ...(await identity(root)) });

  const out = join(root, kit.outDir);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  await rm(join(root, ENTRY_DIR), { recursive: true, force: true });
  await write(join(root, entryPath()), entry(kit));
  for (const endpoint of kit.endpoints) {
    if (endpoint.preset !== undefined) {
      await write(endpoint.file, stub(endpoint.preset, endpoint.id));
    }
  }
  const services = servicesModule(kit);
  if (services !== undefined) {
    await write(join(root, servicesPath()), services);
  }
  const contracts = contractsModule(kit);
  if (contracts !== undefined) {
    await write(join(root, contractsPath()), contracts);
  }

  await bundle(kit);
  await writeFile(join(out, MANIFEST), json(manifest(kit)));
  await writeFile(join(out, OPENAPI), json(kit.openapi));

  return { outDir: kit.outDir, files: await list(out) };
};
