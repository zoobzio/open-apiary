import type {
  AnyEndpoint,
  Bundle,
  BundleEntry,
  Caller,
  ManifestEntry,
} from "@open-apiary/schema";
import type { Apiary, ApiaryOptions, RawInput, Result } from "./types";

import { ApiaryError, isEndpoint } from "@open-apiary/schema";

import { InvalidRouteModuleError, UnknownEndpointError } from "./error";
import { invoke } from "./invoke";

/** The data of a bundle entry: the entry less its loader. */
const dataOf = (entry: BundleEntry): ManifestEntry => {
  const { id, method, route, status, scopes, tags } = entry;
  return { id, method, route, status, scopes, tags };
};

/**
 * Makes an {@link Apiary} service over a bundle. The bundle is the default
 * export of the package that `apiary build` wrote. The service imports
 * nothing of an endpoint before the first call of it, so a server that never
 * serves a route never loads it.
 *
 * ```ts
 * import bundle from "@acme/api";
 * import document from "@acme/api/openapi.json" with { type: "json" };
 *
 * const apiary = makeApiary(bundle, { document });
 * const { status, body } = await apiary.respond(
 *   "getUsersById",
 *   { path: { id } },
 *   { scopes: ["users:read"] },
 * );
 * ```
 *
 * @param bundle - The bundle.
 * @param options - The authorization function and the OpenAPI document.
 * @returns The service.
 */
export const makeApiary = <B extends Bundle>(
  bundle: B,
  options: ApiaryOptions = {},
): Apiary<B> => {
  /** The load of each endpoint that a call asked for, by operation id. */
  const loads = new Map<string, Promise<AnyEndpoint>>();

  /** Returns the entry of an id, or throws for an id that the bundle lacks. */
  const entryOf = (id: string): BundleEntry => {
    const entry = Object.hasOwn(bundle.endpoints, id)
      ? bundle.endpoints[id]
      : undefined;
    if (entry === undefined) {
      throw new UnknownEndpointError(id);
    }
    return entry;
  };

  const endpoints = Object.values(bundle.endpoints).map(dataOf);

  const endpoint = (id: string): ManifestEntry => dataOf(entryOf(id));

  const load = async (id: string): Promise<AnyEndpoint> => {
    const entry = entryOf(id);
    const kept = loads.get(id);
    if (kept !== undefined) {
      return kept;
    }
    const pending = (async () => {
      const module: { default?: unknown } = await entry.load();
      if (!isEndpoint(module.default)) {
        throw new InvalidRouteModuleError(id);
      }
      return module.default;
    })();
    loads.set(id, pending);
    // The handler goes on before a caller sees the promise, so a caller that
    // calls again after a failure starts a new load.
    pending.catch(() => {
      if (loads.get(id) === pending) {
        loads.delete(id);
      }
    });
    return pending;
  };

  const call = async (
    id: string,
    raw: RawInput,
    caller: Caller,
  ): Promise<Result<unknown>> => invoke(await load(id), raw, caller, options);

  const respond = async (
    id: string,
    raw: RawInput,
    caller: Caller,
  ): Promise<Result<unknown>> => {
    const loaded = await load(id);
    try {
      return await invoke(loaded, raw, caller, options);
    } catch (error) {
      if (error instanceof ApiaryError) {
        return {
          status: error.status,
          body: error.body ?? { error: error.message },
        };
      }
      throw error;
    }
  };

  return {
    endpoints,
    document: options.document,
    endpoint,
    load: load as Apiary<B>["load"],
    invoke: call as Apiary<B>["invoke"],
    respond,
  };
};
