/** The virtual module that holds the options of the module for the runtime. */
export const OPTIONS = "#open-apiary/options";

/** The virtual module that holds the OpenAPI document of the package. */
export const OPENAPI = "#open-apiary/openapi";

/** The prefix of the virtual modules of the routes. Each holds the handler of one endpoint. */
export const ROUTES = "#open-apiary/routes";

/**
 * The virtual module that holds the service of the API. Every route imports
 * it, so the server has one service.
 */
export const ENGINE = "#open-apiary/engine";
