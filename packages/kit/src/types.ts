import type { AnyDefinition, Manifest } from "@open-apiary/schema";

/**
 * The parts of an OpenAPI document that a config sets. The kit merges the
 * object over the document that it infers, so each member here wins. Objects
 * merge by key. An array replaces the inferred one.
 */
export interface OpenApiConfig {
  info?: { title?: string; version?: string; [key: string]: unknown };
  servers?: Record<string, unknown>[];
  tags?: Record<string, unknown>[];
  components?: {
    securitySchemes?: Record<string, Record<string, unknown>>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

/**
 * The authored `apiary.config.ts`. It sets where the source lives, where the
 * build writes, and what the OpenAPI document says beyond what the kit
 * infers.
 */
export interface KitConfig {
  /**
   * The directory of the source, relative to the project root. The kit
   * imports every `.ts`, `.mts`, `.js`, and `.mjs` file under it. A file
   * whose default export is an endpoint becomes a route module. Every other
   * file is ignored, and reaches the output only through the imports of an
   * endpoint. The structure of the directory means nothing. A config with
   * `presets` can leave it out: the API is then the presets and no more.
   */
  source?: string;

  /**
   * The presets of the API: the names of packages that `apiary build`
   * wrote. A name can be a sub-path of a package, as `@acme/apis/auth`,
   * when the package holds the build under that sub-path of its `exports`.
   * The build adds every endpoint of each one to this API, so the
   * output serves them beside the endpoints of the source, and the OpenAPI
   * document lists them. Their services come too: the classes that a preset
   * ships fill its contracts in every handler of this API, and the output
   * exports its contracts with those of the config.
   *
   * An endpoint of the source replaces an endpoint of a preset with the same
   * operation id, or with the same method and route. Two presets that share
   * one fail the build. A set of `services` of this config rebinds a
   * contract that a preset fills.
   *
   * The package of each preset is a dependency, or a peer dependency, of the
   * `package.json` of the project root. The output imports the route
   * modules of the preset from it, and holds no copy.
   */
  presets?: string[];

  /**
   * The output directory, relative to the project root. The kit owns it: a
   * build empties it first. Defaults to `.dist`.
   */
  outDir?: string;

  /**
   * The parts of the OpenAPI document to set. `info` defaults to the name
   * and the version of the `package.json` of the project root.
   */
  openapi?: OpenApiConfig;

  /**
   * The security scheme that the scopes of an endpoint bind to. The name is a
   * key of `openapi.components.securitySchemes`. An endpoint with scopes
   * requires it. The kit lists the scopes of each endpoint under that scheme
   * in the `security` of its operation.
   */
  security?: string;

  /**
   * The file that exports the contracts of the services of the API, relative
   * to the project root. The build writes it as `contracts.mjs`, with its
   * declaration, beside the bundle. A server imports the contracts from it
   * to register a class under each one. The route modules import the same
   * module, so the output holds each contract once. Without it, the build
   * writes no contracts module.
   */
  contracts?: string;

  /**
   * The file that exports the services of the API, relative to the project
   * root: the classes that the API ships for its own contracts. Its default
   * export is a set that `apiary.services()` makes. The build writes it as
   * `services.mjs`, with the sets of the presets before it, and the bundle
   * holds the same list. `makeApiary` provides each class to its container,
   * so a handler of this API, and of every API that takes this one as a
   * preset, resolves the service. A server registers a class only for a
   * contract that no set fills, or to replace one.
   */
  services?: string;
}

/**
 * One preset of a build: the name of its package, with its sub-path if it
 * has one, and its manifest.
 */
export interface Preset {
  name: string;
  manifest: Manifest;
}

/** One endpoint that the scan found. */
export interface FoundEndpoint {
  /**
   * The absolute path of the file. For an endpoint of a preset, it is the
   * stub that the build writes: a module that exports the route module of
   * the preset again.
   */
  file: string;

  /** The definition of the endpoint. */
  definition: AnyDefinition;

  /** The name of the preset that the endpoint comes from. */
  preset?: string;
}

/** What the scan found in the source. */
export interface Found {
  endpoints: FoundEndpoint[];

  /** The absolute path of every file that the scan imported. */
  files: string[];
}

/** An endpoint with its operation id, after validation. */
export interface Identified extends FoundEndpoint {
  id: string;
}

/**
 * The validated form of a build. The emitters read it. A consumer that holds
 * the endpoints of a package, such as a framework module, can build one and
 * emit the same modules that the CLI writes.
 */
export interface Kit {
  /** The endpoints, in id order. */
  endpoints: Identified[];

  /** The OpenAPI document. */
  openapi: Record<string, unknown>;

  /** The absolute project root. */
  root: string;

  /** The output directory, normalized and relative to the project root. */
  outDir: string;

  /** The absolute path of every source file that the scan imported. */
  files: string[];

  /** The absolute path of the contracts file, when the config names one. */
  contracts?: string;

  /** The absolute path of the services file, when the config names one. */
  services?: string;

  /** The presets, in the order of the config. */
  presets?: Preset[];

  /**
   * The key of each contract that the services of the build fill, in key
   * order: those of the presets and those of the services file. Present
   * when the build has a services module.
   */
  provides?: string[];
}

/** The options of {@link generate}: the project root and the identity of the project. */
export interface GenerateOptions {
  /** The project root. The source and the output directory resolve from it. Defaults to the working directory. */
  cwd?: string;

  /** The name of the project, for the default `info.title`. */
  name?: string;

  /** The version of the project, for the default `info.version`. */
  version?: string;
}

/** The options of {@link build}: the project root and the config file. */
export interface BuildOptions {
  /** The project root. Defaults to the working directory. */
  root?: string;

  /** The config file, relative to the root. Defaults to `apiary.config.ts`. */
  config?: string;
}

/** What {@link build} wrote. */
export interface Output {
  /** The output directory, relative to the project root. */
  outDir: string;

  /** The paths of the files, relative to the output directory. */
  files: string[];
}
