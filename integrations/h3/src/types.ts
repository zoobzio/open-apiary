import type { EventHandler, H3Event } from "h3";
import type { AnyEndpoint, Caller, Options, RouteModule } from "open-apiary";

/**
 * What a route handler is made from: an endpoint, or a function that loads
 * the route module of one. The `load` of a bundle entry is such a function.
 */
export type RouteSource = AnyEndpoint | (() => Promise<RouteModule>);

/**
 * The options of {@link defineApiaryRoute}.
 *
 * - `caller` builds the caller of a request, for example from a bearer
 *   token. The default reads `event.context.apiary.caller`, which a
 *   middleware sets, and falls back to a caller with no scopes.
 * - `authorize` is the authorization function of `invoke`.
 */
export interface RouteOptions extends Options {
  caller?: (event: H3Event) => Caller | Promise<Caller>;
}

/**
 * The options of {@link createApiaryRouter}.
 *
 * - `base` is the prefix of every route, such as `/api`. The default is the
 *   root.
 * - `document` is the OpenAPI document of the package: the `openapi.json`
 *   that `apiary build` wrote. Without it, the router serves no document and
 *   no page.
 * - `openapi` is the path of the document under `base`. The default is
 *   `/openapi.json`. `false` serves no document.
 * - `docs` is the path of the Scalar page under `base`. The default is
 *   `/docs`. `false` serves no page, and so does `openapi: false`.
 */
export interface RouterOptions extends RouteOptions {
  base?: string;
  document?: Record<string, unknown>;
  openapi?: string | false;
  docs?: string | false;
}

/** The handler of one endpoint. */
export type ApiaryRoute = EventHandler;
