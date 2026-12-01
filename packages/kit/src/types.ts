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
 * The authored `apiary.config.ts`. It names the presets and says what the
 * OpenAPI document holds beyond what the kit infers. It names no file: the
 * layout of the source directory is fixed.
 *
 * ```
 * src/
 *   endpoints/   the endpoints, as the default or the named exports of a file
 *   providers/   one provider class in each file, as its default export
 *   contracts/   the contracts of the providers, as named exports
 *   exceptions/  the exception classes of the API, as named exports
 *   types/       the interfaces of the contracts, and any other type
 * ```
 *
 * Each directory is optional. Under `endpoints/` and `providers/`, the build
 * skips a file or a directory whose name starts with `_`, and a file named
 * `*.test.*` or `*.spec.*`, so a helper or a test can sit beside the code.
 */
export interface KitConfig {
  /**
   * The source directory, relative to the project root. Defaults to `./src`.
   * A config with `presets` needs none: the API is then the presets and no
   * more.
   */
  source?: string;

  /**
   * The presets of the API: the names of packages that `apiary build`
   * wrote. A name can be a sub-path of a package, as `@acme/apis/auth`,
   * when the package holds the build under that sub-path of its `exports`.
   *
   * The build lays the presets down in the order of the list, and the
   * source over them. A later layer replaces an endpoint of an earlier one
   * with the same operation id, or the same method and route, and a provider
   * of an earlier one for the same contract. The contracts, the exceptions, and
   * the types of every layer are exports of the output.
   *
   * The package of each preset is a dependency, or a peer dependency, of the
   * `package.json` of the project root. The output imports the preset from
   * it, and holds no copy.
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
   * The security scheme of the endpoints that require a caller. The name is
   * a key of `openapi.components.securitySchemes`. An endpoint with
   * `withAuth` or with scopes requires it. The kit lists the scheme, with
   * the scopes of the endpoint, in the `security` of its operation.
   */
  security?: string;

  /**
   * The scopes of the API: every scope that an endpoint may ask for. With
   * the list, the build fails for an endpoint, of the source or of a
   * preset, that asks for a scope outside it. Without it, an endpoint asks
   * for any scope. The list comes from where the server takes its scopes,
   * such as the `scopes_supported` of the OAuth 2.0 Protected Resource
   * Metadata of the API (RFC 9728).
   */
  scopes?: readonly string[];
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

  /**
   * The name of the export of the file that is the endpoint, when it is not
   * the default one. The build writes a stub for such an endpoint: a module
   * whose default export is that export of the file.
   */
  export?: string;

  /** The definition of the endpoint. */
  definition: AnyDefinition;

  /** The name of the preset that the endpoint comes from. */
  preset?: string;
}

/** What the scan found under `endpoints/`. */
export interface Found {
  endpoints: FoundEndpoint[];

  /** The absolute path of every file that the scan imported. */
  files: string[];
}

/** One provider that the scan found under `providers/`. */
export interface FoundProvider {
  /** The absolute path of the file. Its default export is the class. */
  file: string;

  /** The key of the contract that the class fills. */
  key: string;
}

/** What the scan found under `contracts/`. */
export interface FoundContracts {
  /** The absolute path of every file, in path order. */
  files: string[];

  /** The key of every contract that the files export, in key order. */
  keys: string[];
}

/** What the scan found under `exceptions/`. */
export interface FoundExceptions {
  /** The absolute path of every file, in path order. */
  files: string[];

  /** The code of every exception class that the files export, in code order. */
  codes: string[];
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

  /** The absolute path of every file under `endpoints/` that the scan imported. */
  files: string[];

  /** The providers of the source, in path order. */
  providers?: FoundProvider[];

  /** The absolute path of every file under `contracts/`, in path order. */
  contracts?: string[];

  /** The absolute path of every file under `exceptions/`, in path order. */
  exceptions?: string[];

  /** The absolute path of every file under `types/`, in path order. */
  types?: string[];

  /** The presets, in the order of the config. */
  presets?: Preset[];

  /**
   * The key of each contract that the providers of the build fill, in key
   * order: those of the presets and those of the source. Present when the
   * build has a providers module.
   */
  provides?: string[];

  /**
   * The key of each contract of the build, in key order: those of the
   * presets and those of the source. Present when the build has a contracts
   * module.
   */
  declares?: string[];

  /**
   * The code of each exception class of the build, in code order: those of the
   * presets and those of the source. Present when the build has an exceptions
   * module.
   */
  raises?: string[];

  /** Whether the build has a types module: the source or a preset has types. */
  typed?: boolean;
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

  /**
   * The config file, relative to the root. Defaults to `apiary.config.ts`,
   * and a root with no such file builds with an empty config.
   */
  config?: string;
}

/** What {@link build} wrote. */
export interface Output {
  /** The output directory, relative to the project root. */
  outDir: string;

  /** The paths of the files, relative to the output directory. */
  files: string[];
}
