import type { EventHandler, H3Event } from "h3";
import type { Caller } from "open-apiary";

/**
 * The options of {@link defineApiaryRoute}.
 *
 * - `caller` builds the caller of a request, for example from a bearer
 *   token, or returns `undefined` for a request with none. The default
 *   reads `event.context.apiary.caller`, which a middleware sets.
 */
export interface RouteOptions {
  caller?: (event: H3Event) => Caller | undefined | Promise<Caller | undefined>;
}

/**
 * The options of {@link createApiaryRouter}.
 *
 * - `base` is the prefix of every route, such as `/api`. The default is the
 *   root.
 * - `openapi` is the path of the document under `base`. The default is
 *   `/openapi.json`. `false` serves no document. A service with no document
 *   serves none either.
 * - `docs` is the path of the Scalar page under `base`. The default is
 *   `/docs`. `false` serves no page, and so does `openapi: false`.
 */
export interface RouterOptions extends RouteOptions {
  base?: string;
  openapi?: string | false;
  docs?: string | false;
}

/** The handler of one endpoint. */
export type ApiaryRoute = EventHandler;
