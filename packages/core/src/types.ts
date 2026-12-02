import type {
  Container,
  Contract,
  ProviderClass,
} from "@open-apiary/container";
import type {
  AnyEndpoint,
  Bundle,
  Caller,
  Context,
  ManifestEntry,
  OutputOfEndpoint,
} from "@open-apiary/schema";

/**
 * The input of a call, as the framework hands it over. Each part is what the
 * request carried, with no parse. The core runs the validators of the
 * endpoint on it. A missing `path`, `query`, or `headers` counts as an empty
 * object.
 *
 * `form` is the form of a request that carried one, as a `FormData` or as
 * an object with one member for each field. A request with any other body
 * has none, and an endpoint with a `form` validator then answers with a
 * 415.
 */
export interface RawInput {
  path?: unknown;
  query?: unknown;
  headers?: unknown;
  body?: unknown;
  form?: unknown;
}

/**
 * The answer of a call: the status and the body. `headers` is set on the
 * answer that is a problem: its `content-type` is `application/problem+json`.
 */
export interface Result<T> {
  status: number;
  body: T;
  headers?: { readonly [name: string]: string };
}

/** One issue of an output that fails its validator. */
export interface OutputIssue {
  /** The JSON Pointer of the value inside the output, as a URI fragment. */
  readonly pointer: string;

  /** What is wrong with the value. */
  readonly detail: string;
}

/** What `onError` learns of the call that failed. */
export interface Failure {
  /** The operation id of the endpoint. */
  readonly id: string;

  /** Who called, or `undefined` for a request with no caller. */
  readonly caller: Caller | undefined;
}

/** The options of {@link invoke}. */
export interface Options {
  /**
   * Decides whether a caller may call an endpoint with the given scopes. The
   * default requires every scope of the endpoint in the scopes of the
   * caller. The core does not call it for an endpoint with no scopes.
   */
  authorize?: (caller: Caller, scopes: readonly string[]) => boolean;

  /**
   * The container of the providers that a handler resolves with
   * `ctx.resolve`. The core opens one lifetime of it for the call and disposes
   * the lifetime after the handler. The core provides the log to a
   * container that lacks one. Without a container, a `ctx.resolve`
   * of any other contract throws `UnregisteredProviderError`.
   */
  container?: Container<Context>;
}

/**
 * The options of {@link makeApiary}. `authorize` is the authorization
 * function of every call of the engine. `container` replaces the container
 * that the engine makes, for a server that shares one between engines.
 */
export interface ApiaryOptions extends Options {
  /**
   * The OpenAPI document of the bundle: the `openapi.json` that
   * `apiary build` wrote. The engine holds it for the integration, which
   * serves it.
   */
  document?: Record<string, unknown>;

  /**
   * Takes each error that `respond` answers with a 500 for: an error that
   * is no `ApiaryException`, an `UndeclaredExceptionError` around one that the endpoint
   * does not declare, or an `InvalidExtensionsError`. It is where a server
   * logs and traces. The default writes the error to the log of the API,
   * the provider under `LogContract`, as an `errors.unhandled` entry. An
   * error of the function itself is dropped.
   */
  onError?: (error: unknown, failure: Failure) => void | Promise<void>;

  /**
   * The challenge of a 401: the value of its `WWW-Authenticate` header,
   * such as `Bearer`. RFC 9110 requires the header on a 401, and only the
   * server knows its scheme. A 401 whose throw gives a
   * `www-authenticate` of its own keeps it. Without either, `respond`
   * sends no such header.
   */
  challenge?: string;
}

/** The operation ids of a bundle, as a union. */
export type IdOf<B extends Bundle> = keyof B["endpoints"] & string;

/**
 * The endpoint of one entry of a bundle. The type comes from the `load` of
 * the entry, so a bundle that `apiary build` wrote types each call.
 */
export type EndpointOf<
  B extends Bundle,
  K extends IdOf<B>,
> = B["endpoints"][K] extends {
  load(): Promise<{ readonly default: infer E extends AnyEndpoint }>;
}
  ? E
  : AnyEndpoint;

/**
 * The runtime engine of an API. {@link makeApiary} makes it over the bundle
 * that `apiary build` wrote. The engine lists the endpoints, loads each one
 * at its first use, and runs the calls. It does no HTTP. A framework
 * integration turns a request into a raw input and a caller, and sends what
 * the engine answers.
 *
 * The engine also holds the container of the API, with the classes that
 * the bundle ships: the providers of the package and of its presets. Each
 * call resolves them through its context.
 */
export interface Apiary<B extends Bundle = Bundle> {
  /**
   * The data of each endpoint, in the order of the bundle. An integration
   * registers one route for each entry. A read loads no endpoint.
   */
  readonly endpoints: readonly ManifestEntry[];

  /** The OpenAPI document, when the options gave one. */
  readonly document: Record<string, unknown> | undefined;

  /**
   * Returns the data of one endpoint.
   *
   * @throws UnknownEndpointError when the bundle has no endpoint with the id.
   */
  endpoint: (id: IdOf<B>) => ManifestEntry;

  /**
   * Loads one endpoint. The first call imports the route module, and every
   * later call gets the same endpoint. A load that fails runs again at the
   * next call.
   *
   * @throws UnknownEndpointError when the bundle has no endpoint with the id.
   * @throws InvalidRouteModuleError when the default export of the route
   * module is not an endpoint.
   */
  load: <K extends IdOf<B>>(id: K) => Promise<EndpointOf<B, K>>;

  /**
   * Calls one endpoint: loads it and runs {@link invoke} on it with the
   * options of the engine. Every error of `load` and of `invoke` reaches
   * the caller.
   */
  invoke: <K extends IdOf<B>>(
    id: K,
    raw: RawInput,
    caller: Caller | undefined,
  ) => Promise<Result<OutputOfEndpoint<EndpointOf<B, K>>>>;

  /**
   * Calls one endpoint and answers as HTTP does. A success is the status and
   * the body of the endpoint. An exception that the endpoint may answer with is
   * its status and its problem details object, as RFC 9457 defines it: an
   * exception of `withExceptions`, an invalid input, a request with no caller for an
   * endpoint that requires one, or a caller without the scopes. The
   * headers that the class of the exception declares go with it.
   * Any other error is a 500 with a problem that says nothing of the cause,
   * and goes to `onError`.
   *
   * @throws UnknownEndpointError when the bundle has no endpoint with the id.
   */
  respond: (
    id: IdOf<B>,
    raw: RawInput,
    caller: Caller | undefined,
  ) => Promise<Result<unknown>>;

  /**
   * Checks that a class fills every contract of the bundle. An integration
   * calls it when it mounts the engine, so a server fails at startup. Each
   * `invoke` and `respond` runs it too, until it passes once.
   *
   * @throws UnfilledContractsError when a contract has no class. The error
   * lists every such contract.
   */
  check: () => void;

  /**
   * Registers a provider class under a contract, in place of the class that
   * the bundle ships under it. It is for a test, which puts a fake where
   * the provider was: an API fills its contracts with the classes under its
   * `providers/`. Returns the engine, so the calls chain.
   *
   * ```ts
   * const apiary = makeApiary(bundle).register(UsersContract, FakeUsers);
   * ```
   *
   * @throws DuplicateProviderError when the contract has a registered class
   * already, or when a call built its singleton already.
   */
  register: <T>(
    contract: Contract<T>,
    provider: ProviderClass<NoInfer<T>, Context>,
  ) => Apiary<B>;

  /**
   * Disposes the singletons that the calls built, the last one first. A
   * server calls it when it shuts down, after the last call. A later
   * `ctx.resolve` throws `DisposedError`.
   */
  dispose: () => Promise<void>;
}
