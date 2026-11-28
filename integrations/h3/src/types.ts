import type { EventHandler, H3Event } from "h3";
import type { Apiary, Bundle, Caller, Options } from "open-apiary";

/**
 * The options of {@link defineApiaryHandler}.
 *
 * - `base` is the path that the handler is mounted at, such as `/api`. The
 *   handler removes it from the path of a request before it matches a route.
 *   The default is the root.
 * - `caller` builds the caller of a request, for example from a bearer
 *   token. The default reads `event.context.apiary.caller`, which a
 *   middleware sets, and falls back to a caller with no scopes.
 * - `authorize` is the authorization function of `makeApiary`.
 * - `openapi` is the path of the OpenAPI document under `base`. The default
 *   is `/openapi.json`. `false` serves no document.
 * - `docs` is the path of the Scalar page under `base`. The default is
 *   `/docs`. `false` serves no page, and so does `openapi: false`.
 */
export interface HandlerOptions extends Options {
  base?: string;
  caller?: (event: H3Event) => Caller | Promise<Caller>;
  openapi?: string | false;
  docs?: string | false;
}

/**
 * The event handler of a bundle. `api` is the service that the handler runs,
 * for `stop` at shutdown, for events with `on`, or for a direct `invoke`.
 */
export type ApiaryHandler<B extends Bundle = Bundle> = EventHandler & {
  readonly api: Apiary<B>;
};
