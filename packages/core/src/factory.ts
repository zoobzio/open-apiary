import type {
  AnyEndpoint,
  Bundle,
  BundleEntry,
  Caller,
  Context,
  ContractedProvider,
  ManifestEntry,
} from "@open-apiary/schema";
import type { Apiary, ApiaryOptions, Failure, RawInput, Result } from "./types";

import { makeContainer } from "@open-apiary/container";
import {
  DEFINITION,
  exceptionsOf,
  InternalException,
  isApiaryException,
  isEndpoint,
  LogContract,
  PROBLEM_TYPE,
  problemOf,
} from "@open-apiary/schema";

import {
  InvalidExtensionsError,
  InvalidHeadersError,
  InvalidRouteModuleError,
  UndeclaredExceptionError,
  UnfilledContractsError,
  UnknownEndpointError,
} from "./error";
import { invoke } from "./invoke";
import { withBase } from "./providers";

/** The headers of an exception response. */
const PROBLEM_HEADERS = { "content-type": PROBLEM_TYPE } as const;

/** The problem of a 500: the answer for an error that no endpoint declares. */
const INTERNAL = problemOf(new InternalException());

/** The data of a bundle entry: the entry less its loader. */
const dataOf = (entry: BundleEntry): ManifestEntry => {
  const { id, method, route, status, scopes, tags } = entry;
  return { id, method, route, status, scopes, tags };
};

/**
 * Makes an {@link Apiary} engine over a bundle. The bundle is the default
 * export of the package that `apiary build` wrote. The engine imports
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
 * @returns The engine. Its container holds the providers of the bundle: the
 * classes that the package and its presets ship for their own contracts.
 */
export const makeApiary = <B extends Bundle>(
  bundle: B,
  options: ApiaryOptions = {},
): Apiary<B> => {
  /** The container of the engine, and the options of each call with it. */
  const container = options.container ?? makeContainer<Context>();
  const run = { ...options, container };

  // Every API has a log and errors. A class that the container has under
  // one of them stays, and a class of the bundle takes its place.
  withBase(container);

  // The providers of the bundle fill their contracts. A later class takes
  // the contract of an earlier one, and a registered class takes both.
  for (const provider of bundle.providers ?? []) {
    container.provide(provider.contract, provider as ContractedProvider);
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

  /** The `onError` of an engine with none: it writes the error to the log. */
  const write = (error: unknown, failure: Failure): void => {
    container.root
      .resolve(LogContract)
      .error("errors.unhandled", { endpoint: failure.id, error });
  };

  /** Hands an error to `onError`, and drops what the function throws. */
  const report = async (error: unknown, failure: Failure): Promise<void> => {
    try {
      await (options.onError ?? write)(error, failure);
    } catch {
      // The answer of the call is the 500. An error of the report cannot
      // take its place.
    }
  };

  /**
   * Makes the problem of an exception that the endpoint may answer with, from
   * the class that the endpoint declares. Returns the error to report when
   * the endpoint may not: the error as it is, or one that says why.
   */
  const problem = (
    id: string,
    loaded: AnyEndpoint | undefined,
    error: unknown,
  ): { answer: Result<unknown> } | { fault: unknown } => {
    if (loaded === undefined || !isApiaryException(error)) {
      return { fault: error };
    }
    const declared = exceptionsOf(loaded[DEFINITION]).find(
      ({ code }) => code === error.code,
    );
    if (declared === undefined) {
      return { fault: new UndeclaredExceptionError(id, error) };
    }
    const extensions = declared.extensions?.safeParse(error.extensions);
    if (extensions !== undefined && !extensions.success) {
      return {
        fault: new InvalidExtensionsError(id, error, extensions.error.message),
      };
    }
    const headers = declared.headers?.safeParse(error.headers ?? {});
    if (headers !== undefined && !headers.success) {
      return {
        fault: new InvalidHeadersError(id, error, headers.error.message),
      };
    }
    // The headers that the class declares, each as the text that is sent.
    const sent: { [name: string]: string } = {};
    for (const [name, value] of Object.entries(headers?.data ?? {})) {
      if (value !== undefined && value !== null) {
        sent[name.toLowerCase()] = String(value);
      }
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
        // A challenge of the throw takes the place of the one of the
        // options, and no header takes the place of the content type.
        headers: {
          ...(challenge !== undefined && { "www-authenticate": challenge }),
          ...sent,
          ...PROBLEM_HEADERS,
        },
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
    register: (contract, provider) => {
      container.register(contract, provider);
      return apiary;
    },
    dispose: () => container.dispose(),
  };
  return apiary;
};
