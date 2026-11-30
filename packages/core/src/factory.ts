import type {
  AnyEndpoint,
  Bundle,
  BundleEntry,
  Caller,
  Context,
  ContractedService,
  ManifestEntry,
} from "@open-apiary/schema";
import type { Apiary, ApiaryOptions, Failure, RawInput, Result } from "./types";

import { makeContainer } from "@open-apiary/container";
import {
  DEFINITION,
  errorsOf,
  InternalError,
  isApiaryError,
  isEndpoint,
  PROBLEM_TYPE,
  problemOf,
} from "@open-apiary/schema";

import {
  InvalidExtensionsError,
  InvalidRouteModuleError,
  UndeclaredError,
  UnfilledContractsError,
  UnknownEndpointError,
} from "./error";
import { invoke } from "./invoke";

/** The headers of an error response. */
const PROBLEM_HEADERS = { "content-type": PROBLEM_TYPE } as const;

/** The problem of a 500: the answer for an error that no endpoint declares. */
const INTERNAL = problemOf(new InternalError());

/** The `onError` of a service with none: it writes the error. */
const defaultOnError = (error: unknown): void => {
  console.error(error);
};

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
    caller: Caller | undefined,
  ): Promise<Result<unknown>> => {
    check();
    return invoke(await load(id), raw, caller, run);
  };

  /** Hands an error to `onError`, and drops what the function throws. */
  const report = async (error: unknown, failure: Failure): Promise<void> => {
    try {
      await (options.onError ?? defaultOnError)(error, failure);
    } catch {
      // The answer of the call is the 500. An error of the report cannot
      // take its place.
    }
  };

  /**
   * Makes the problem of an error that the endpoint may answer with, from
   * the class that the endpoint declares. Returns the error to report when
   * the endpoint may not: the error as it is, or one that says why.
   */
  const problem = (
    id: string,
    loaded: AnyEndpoint | undefined,
    error: unknown,
  ): { answer: Result<unknown> } | { fault: unknown } => {
    if (loaded === undefined || !isApiaryError(error)) {
      return { fault: error };
    }
    const declared = errorsOf(loaded[DEFINITION]).find(
      ({ code }) => code === error.code,
    );
    if (declared === undefined) {
      return { fault: new UndeclaredError(id, error) };
    }
    const extensions = declared.extensions?.safeParse(error.extensions);
    if (extensions !== undefined && !extensions.success) {
      return {
        fault: new InvalidExtensionsError(id, error, extensions.error.message),
      };
    }
    // The class of the endpoint sets the status, the title, and the type,
    // so the answer is what the document says.
    const { code, status, title, type } = declared;
    const challenge = status === 401 ? options.challenge : undefined;
    return {
      answer: {
        status,
        body: problemOf(
          { code, status, title, type, detail: error.detail },
          extensions?.data ?? {},
        ),
        headers:
          challenge === undefined
            ? PROBLEM_HEADERS
            : { ...PROBLEM_HEADERS, "www-authenticate": challenge },
      },
    };
  };

  const respond = async (
    id: string,
    raw: RawInput,
    caller: Caller | undefined,
  ): Promise<Result<unknown>> => {
    entryOf(id);
    let loaded: AnyEndpoint | undefined;
    try {
      check();
      loaded = await load(id);
      return await invoke(loaded, raw, caller, run);
    } catch (error) {
      const outcome = problem(id, loaded, error);
      if ("answer" in outcome) {
        return outcome.answer;
      }
      await report(outcome.fault, { id, caller });
      return {
        status: INTERNAL.status,
        body: INTERNAL,
        headers: PROBLEM_HEADERS,
      };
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
