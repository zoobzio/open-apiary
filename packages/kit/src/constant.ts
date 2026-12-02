/** The config file that the CLI reads from the project root when `--config` is absent. */
export const FILENAME = "apiary.config.ts";

/** The default output directory, relative to the project root. */
export const OUT_DIR = ".dist";

/** The directory of the generated entry module, relative to the project root. */
export const ENTRY_DIR = ".apiary";

/** The name of the generated entry module. The bundle takes its name from it. */
export const ENTRY = "index.ts";

/** The OpenAPI document that a build writes beside the bundle. */
export const OPENAPI = "openapi.json";

/**
 * The name of the types of the OpenAPI document, with no extension. The
 * build writes the declaration beside the document, and the package exports
 * it under this name.
 */
export const OPENAPI_TYPES = "openapi";

/** The file name of the manifest in the output directory. */
export const MANIFEST = "manifest.json";

/** The directory of the route modules in the output directory. */
export const ROUTES = "routes";

/** The default source directory, relative to the project root. */
export const SOURCE = "./src";

/**
 * The directory of the endpoints, under the source directory. The build
 * imports every file under it, and each one exports an endpoint or more, by
 * default or by name.
 */
export const ENDPOINTS = "endpoints";

/**
 * The directory of the providers, under the source directory, and the name
 * of the providers module in the output directory, with no extension. The
 * build imports every file under the directory, and each one exports a
 * provider class by default.
 */
export const PROVIDERS = "providers";

/**
 * The directory of the contracts, under the source directory, and the name
 * of the contracts module in the output directory, with no extension. The
 * build exports every export of every file under the directory.
 */
export const CONTRACTS = "contracts";

/**
 * The directory of the exceptions, under the source directory, and the name of
 * the exceptions module in the output directory, with no extension. The build
 * exports every export of every file under the directory, and checks each
 * exception class among them.
 */
export const EXCEPTIONS = "exceptions";

/**
 * The directory of the types, under the source directory, and the name of
 * the types module in the output directory, with no extension. The build
 * exports every type of every file under the directory, and runs none.
 */
export const TYPES = "types";

/** The version of the OpenAPI specification that the kit writes. */
export const OPENAPI_VERSION = "3.1.0";

/** The extensions of the source files that the scan imports. */
export const EXTENSIONS = [".ts", ".mts", ".js", ".mjs"] as const;
