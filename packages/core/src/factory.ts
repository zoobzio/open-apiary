import type {
  AnyEndpoint,
  Bundle,
  BundleEntry,
  Caller,
  Context,
  ContractedService,
  ManifestEntry,
} from "@open-apiary/schema";
import type { Apiary, ApiaryOptions, RawInput, Result } from "./types";

import { makeContainer } from "@open-apiary/container";
import { ApiaryError, isEndpoint } from "@open-apiary/schema";

import {
  InvalidRouteModuleError,
  UnfilledContractsError,
  UnknownEndpointError,
} from "./error";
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
 * @param options - The authorization function, the OpenAPI document, and
 * the container.
 * @returns The service. Its container holds the services of the bundle: the
 * classes that the package and its presets ship for their own contracts.
 */
export const makeApiary = <B extends Bundle>(
  bundle: B,
  options: ApiaryOptions = {},
): Apiary<B> => {
  /** The container of the service, and the options of each call with it. */
  const container = options.container ?? makeContainer<Context>();
  const run = { ...options, container };

  // The services of the bundle fill their contracts. A later class takes
  // the contract of an earlier one, and a registered class takes both.
  for (const service of bundle.services ?? []) {
    container.provide(service.contract, service as ContractedService);
  }

  /** Whether a check found a class under every contract of the bundle. */
  let filled = false;

  const check = (): void => {
    if (filled) {
      return;
    }
    const open = (bundle.contracts ?? []).filter(
      (key) => !container.has({ key }),
    );
    if (open.length > 0) {
      throw new UnfilledContractsError(open);
    }
    filled = true;
  };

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
  ): Promise<Result<unknown>> => {
    check();
    return invoke(await load(id), raw, caller, run);
  };

  const respond = async (
    id: string,
    raw: RawInput,
    caller: Caller,
  ): Promise<Result<unknown>> => {
    check();
    const loaded = await load(id);
    try {
      return await invoke(loaded, raw, caller, run);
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

  const apiary: Apiary<B> = {
    endpoints,
    document: options.document,
    endpoint,
    load: load as Apiary<B>["load"],
    invoke: call as Apiary<B>["invoke"],
    respond,
    check,
    register: (contract, service) => {
      container.register(contract, service);
      return apiary;
    },
    dispose: () => container.dispose(),
  };
  return apiary;
};
