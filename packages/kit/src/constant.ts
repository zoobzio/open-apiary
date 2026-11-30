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

/** The file name of the manifest in the output directory. */
export const MANIFEST = "manifest.json";

/** The directory of the route modules in the output directory. */
export const ROUTES = "routes";

/** The default source directory, relative to the project root. */
export const SOURCE = "./src";

/**
 * The directory of the endpoints, under the source directory. The build
 * imports every file under it, and each one exports an endpoint by default.
 */
export const ENDPOINTS = "endpoints";

/**
 * The directory of the services, under the source directory, and the name
 * of the services module in the output directory, with no extension. The
 * build imports every file under the directory, and each one exports a
 * service class by default.
 */
export const SERVICES = "services";

/**
 * The directory of the contracts, under the source directory, and the name
 * of the contracts module in the output directory, with no extension. The
 * build exports every export of every file under the directory.
 */
export const CONTRACTS = "contracts";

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

/** The reason phrases of the statuses that a response description names. */
export const REASONS: { readonly [status: number]: string } = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  410: "Gone",
  412: "Precondition Failed",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
};
