import type { Container, Contract, ServiceClass } from "@open-apiary/container";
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
 */
export interface RawInput {
  path?: unknown;
  query?: unknown;
  headers?: unknown;
  body?: unknown;
}

/** The answer of a call: the success status and the validated body. */
export interface Result<T> {
  status: number;
  body: T;
}

/** One issue of an input or an output that fails its validator. */
export interface Issue {
  /** The part of the input, or `output`. */
  readonly part: "path" | "query" | "headers" | "body" | "output";

  /** The path of the value inside the part. */
  readonly path: readonly PropertyKey[];

  /** What is wrong with the value. */
  readonly message: string;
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
   * The container of the services that a handler resolves with
   * `ctx.resolve`. The core opens one scope of it for the call and disposes
   * the scope after the handler. Without one, every `ctx.resolve` throws
   * `UnregisteredServiceError`.
   */
  container?: Container<Context>;
}

/**
 * The options of {@link makeApiary}. `authorize` is the authorization
 * function of every call of the service. `container` replaces the container
 * that the service makes, for a server that shares one between services.
 */
export interface ApiaryOptions extends Options {
  /**
   * The OpenAPI document of the bundle: the `openapi.json` that
   * `apiary build` wrote. The service holds it for the integration, which
   * serves it.
   */
  document?: Record<string, unknown>;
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
 * The runtime service of an API. {@link makeApiary} makes it over the bundle
 * that `apiary build` wrote. The service lists the endpoints, loads each one
 * at its first use, and runs the calls. It does no HTTP. A framework
 * integration turns a request into a raw input and a caller, and sends what
 * the service answers.
 *
 * The service also holds the container of the API, with the classes that
 * the bundle ships: the services of the package and of its presets. Each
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
   * options of the service. Every error of `load` and of `invoke` reaches
   * the caller.
   */
  invoke: <K extends IdOf<B>>(
    id: K,
    raw: RawInput,
    caller: Caller,
  ) => Promise<Result<OutputOfEndpoint<EndpointOf<B, K>>>>;

  /**
   * Calls one endpoint and answers as HTTP does. A success is the status and
   * the body of the endpoint. An `ApiaryError` is its status and its body,
   * or `{ error: message }` when it has no body. Any other error reaches the
   * caller.
   */
  respond: (
    id: IdOf<B>,
    raw: RawInput,
    caller: Caller,
  ) => Promise<Result<unknown>>;

  /**
   * Checks that a class fills every contract of the bundle. An integration
   * calls it when it mounts the service, so a server fails at startup. Each
   * `invoke` and `respond` runs it too, until it passes once.
   *
   * @throws UnfilledContractsError when a contract has no class. The error
   * lists every such contract.
   */
  check: () => void;

  /**
   * Registers a service class under a contract, in place of the class that
   * the bundle ships under it. It is for a test, which puts a fake where
   * the service was: an API fills its contracts with the classes under its
   * `services/`. Returns the service, so the calls chain.
   *
   * ```ts
   * const apiary = makeApiary(bundle).register(UsersContract, FakeUsers);
   * ```
   *
   * @throws DuplicateServiceError when the contract has a registered class
   * already, or when a call built its singleton already.
   */
  register: <T>(
    contract: Contract<T>,
    service: ServiceClass<NoInfer<T>, Context>,
  ) => Apiary<B>;

  /**
   * Disposes the singletons that the calls built, the last one first. A
   * server calls it when it shuts down, after the last call. A later
   * `ctx.resolve` throws `DisposedError`.
   */
  dispose: () => Promise<void>;
}
