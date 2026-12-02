import type {
  BuildOptions,
  Found,
  FoundContracts,
  FoundExceptions,
  FoundProvider,
  GenerateOptions,
  Kit,
  KitConfig,
  Output,
} from "./types";

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { bundle } from "./bundle";
import {
  ENTRY_DIR,
  FILENAME,
  MANIFEST,
  OPENAPI,
  OPENAPI_TYPES,
} from "./constant";
import { declaration } from "./declaration";
import {
  contracts as contractsModule,
  contractsPath,
  entry,
  entryPath,
  exceptions as exceptionsModule,
  exceptionsPath,
  manifest,
  named,
  routeFile,
  providers as providersModule,
  providersPath,
  types as typesModule,
  typesPath,
} from "./emit";
import { loadConfig } from "./load";
import { checkExports } from "./package";
import { derive } from "./openapi";
import { compose, loadPreset, readPresets, stub } from "./preset";
import {
  scan,
  scanContracts,
  scanExceptions,
  scanProviders,
  walk,
} from "./scan";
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
 * The scan follows the layout of the source directory: the endpoints that
 * each file under `endpoints/` exports, a provider class in each file under `providers/`,
 * the contracts under `contracts/`, the exception classes under `exceptions/`, and
 * the types under `types/`.
 *
 * @param config - The kit config.
 * @param options - The project root and the identity of the project.
 * @throws InvalidConfigError when the config breaks a rule. The function
 * throws before it reads a file.
 * @throws InvalidPresetError when a preset cannot join the build.
 * @throws InvalidSourceError when the source breaks a rule.
 */
export const generate = async (
  config: KitConfig = {},
  options: GenerateOptions = {},
): Promise<Kit> => {
  const root = resolve(options.cwd ?? process.cwd());
  const paths = validateConfig(config, root);
  const { outDir } = paths;
  const presets = readPresets(paths.presets, root);

  const found: Found =
    paths.endpoints === undefined
      ? { endpoints: [], files: [] }
      : await scan(paths.endpoints, root);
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

  const providers: FoundProvider[] =
    paths.providers === undefined
      ? []
      : await scanProviders(paths.providers, root);
  const contracts: FoundContracts =
    paths.contracts === undefined
      ? { files: [], keys: [] }
      : await scanContracts(paths.contracts, root);
  const exceptions: FoundExceptions =
    paths.exceptions === undefined
      ? { files: [], codes: [] }
      : await scanExceptions(paths.exceptions, root);
  const types = paths.types === undefined ? [] : await walk(paths.types);

  /** The keys of the presets and of the source, with no key twice, in order. */
  const keysOf = (
    kind: "providers" | "contracts" | "exceptions",
    own: string[],
  ): string[] =>
    [
      ...new Set([
        ...presets.flatMap(({ manifest }) => manifest[kind] ?? []),
        ...own,
      ]),
    ].sort();
  /** Whether the source or a preset has a module of the kind. */
  const has = (
    kind: "providers" | "contracts" | "exceptions" | "types",
    own: unknown[],
  ) =>
    own.length > 0 ||
    presets.some(({ manifest }) => manifest[kind] !== undefined);

  return {
    endpoints,
    openapi,
    root,
    outDir,
    files: found.files,
    ...(providers.length > 0 && { providers }),
    ...(contracts.files.length > 0 && { contracts: contracts.files }),
    ...(exceptions.files.length > 0 && { exceptions: exceptions.files }),
    ...(types.length > 0 && { types }),
    ...(presets.length > 0 && { presets }),
    ...(has("providers", providers) && {
      provides: keysOf(
        "providers",
        providers.map(({ key }) => key),
      ),
    }),
    ...(has("contracts", contracts.files) && {
      declares: keysOf("contracts", contracts.keys),
    }),
    ...(has("exceptions", exceptions.files) && {
      raises: keysOf("exceptions", exceptions.codes),
    }),
    ...(has("types", types) && { typed: true }),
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
 * checks the `exports` of the `package.json`, empties the output directory, writes the entry module and the stub of each
 * endpoint of a preset or of a named export, bundles them and the route modules, and writes the
 * manifest, the OpenAPI document, and the types of the document beside them. The CLI runs this function.
 *
 * @param options - The root and the config path.
 * @throws MissingConfigError when the options name a config file that does
 * not exist. A root with no `apiary.config.ts` builds with an empty config.
 * @throws InvalidPackageError when the `package.json` does not export what
 * the build writes. The function throws before it writes a file.
 */
export const build = async (options: BuildOptions = {}): Promise<Output> => {
  const root = resolve(options.root ?? process.cwd());
  const file = resolve(root, options.config ?? FILENAME);
  const config =
    options.config === undefined && !existsSync(file)
      ? {}
      : await loadConfig(file);
  const kit = await generate(config, { cwd: root, ...(await identity(root)) });
  checkExports(kit);

  const out = join(root, kit.outDir);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  await rm(join(root, ENTRY_DIR), { recursive: true, force: true });
  await write(join(root, entryPath()), entry(kit));
  for (const endpoint of kit.endpoints) {
    if (endpoint.preset !== undefined) {
      await write(endpoint.file, stub(endpoint.preset, endpoint.id));
    }
    const reexport = named(root, endpoint);
    if (reexport !== undefined) {
      await write(routeFile(root, endpoint), reexport);
    }
  }
  const providers = providersModule(kit);
  if (providers !== undefined) {
    await write(join(root, providersPath()), providers);
  }
  const contracts = contractsModule(kit);
  if (contracts !== undefined) {
    await write(join(root, contractsPath()), contracts);
  }
  const exceptions = exceptionsModule(kit);
  if (exceptions !== undefined) {
    await write(join(root, exceptionsPath()), exceptions);
  }
  const types = typesModule(kit);
  if (types !== undefined) {
    await write(join(root, typesPath()), types);
  }

  await bundle(kit);
  await writeFile(join(out, MANIFEST), json(manifest(kit)));
  await writeFile(join(out, OPENAPI), json(kit.openapi));
  await writeFile(
    join(out, `${OPENAPI_TYPES}.d.ts`),
    await declaration(kit.openapi),
  );

  return { outDir: kit.outDir, files: await list(out) };
};
