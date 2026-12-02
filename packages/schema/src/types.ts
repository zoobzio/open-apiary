import type { z } from "zod";
import type { Contract, Resolver, ProviderClass } from "@open-apiary/container";
import type { DEFINITION, METHODS } from "./constant";
import type { ApiaryException } from "./exception";

/** An HTTP method that `apiary` defines. */
export type Method = (typeof METHODS)[number];

/**
 * The route of an endpoint. It starts with a slash. A path parameter is a
 * name in braces, as OpenAPI writes it: `/users/{id}`.
 */
export type Route = `/${string}`;

/** The names of the path parameters of a route, as a union. */
export type PathParams<R extends string> =
  R extends `${string}{${infer P}}${infer Rest}` ? P | PathParams<Rest> : never;

/**
 * The validators of an endpoint without a body. Each member validates one
 * part of the input. A missing member means the endpoint reads no such part.
 */
export interface Validators {
  path?: z.ZodObject;
  query?: z.ZodObject;
  headers?: z.ZodObject;
}

/**
 * The validators of an endpoint with a body. `body` validates a JSON body.
 * `form` validates a form: a `multipart/form-data` body, or an
 * `application/x-www-form-urlencoded` one. Each member of the object is one
 * field of the form. An endpoint has one of the two, and not both.
 */
export interface BodyValidators extends Validators {
  body?: z.ZodType;
  form?: z.ZodObject;
}

/**
 * The validators that a method accepts. `GET` and `DELETE` have no body, so
 * `body` and `form` are `never` for them, and such a member fails even
 * beside other members. Any other method takes a `body` or a `form`, and
 * not both.
 */
export type ValidatorsOf<M extends Method> = M extends "GET" | "DELETE"
  ? Validators & { body?: never; form?: never }
  :
      | (Validators & { body?: z.ZodType; form?: never })
      | (Validators & { body?: never; form?: z.ZodObject });

/**
 * The rule that binds the `path` validator to the route. A route with
 * parameters requires a `path` object with one member for each parameter. A
 * route without parameters forbids `path`.
 */
export type PathCheck<R extends string> = [PathParams<R>] extends [never]
  ? { path?: never }
  : { path: z.ZodObject<{ [K in PathParams<R>]: z.ZodType }> };

/**
 * The input of a handler: the parsed value of each validator that the
 * endpoint has. A part that has no validator is absent.
 */
export type InputOf<I> = {
  readonly [
    K in keyof I as NonNullable<I[K]> extends z.ZodType ? K : never
  ]: z.output<NonNullable<I[K]> & z.ZodType>;
};

/**
 * What a handler returns: a value that the output validator accepts, or a
 * promise of one.
 */
export type OutputOf<O extends z.ZodType> = z.input<O> | Promise<z.input<O>>;

/**
 * The caller of an endpoint: who a request is from, once the server knows.
 * The framework builds it from the request, for example from a bearer
 * token. A request with no caller is `undefined`, not a caller with no
 * scopes. `scopes` is what the core checks against the scopes of the
 * endpoint.
 *
 * An API declares the other members once, and every handler reads them
 * typed:
 *
 * ```ts
 * declare module "open-apiary" {
 *   interface Caller {
 *     userId: string;
 *   }
 * }
 * ```
 */
export interface Caller {
  readonly scopes: readonly string[];
  readonly [key: string]: unknown;
}

/**
 * The vocabulary of an API: the names that its endpoints may ask for. It is
 * empty, and an API declares its members once. `scope` is the union of the
 * scopes of the API, and `withScopes` then takes no other:
 *
 * ```ts
 * declare module "open-apiary" {
 *   interface Vocabulary {
 *     scope: "users:read" | "users:write";
 *   }
 * }
 * ```
 *
 * The declaration checks the source of the API. The `scopes` of the config
 * checks the endpoints of its presets too, at the build.
 */
// oxlint-disable-next-line typescript/no-empty-object-type -- an API fills it by declaration merging
export interface Vocabulary {}

/**
 * A scope that an endpoint may ask for: the `scope` of {@link Vocabulary}
 * when the API declares one, else any string.
 */
export type Scope = Vocabulary extends { scope: infer S extends string }
  ? S
  : string;

/** The endpoint of a call, as the context reports it. */
export interface Operation {
  readonly id: string;
  readonly method: Method;
  readonly route: Route;
}

/**
 * The context of one call of a handler. `caller` is who calls, or
 * `undefined` for a request with no caller. `endpoint` names the endpoint.
 * `resolve` returns the provider of a contract, from the classes of the API
 * and its presets, and throws when the contract has none. A per-lifetime provider
 * is built once for the call, and takes this context in its constructor.
 *
 * ```ts
 * .handle((ctx, input) => ctx.resolve(Users).find(input.path.id))
 * ```
 *
 * `log` is the log of the API: the provider under `LogContract`, with no
 * resolve.
 *
 * ```ts
 * .handle((ctx, input) => {
 *   ctx.log.info("users.read", { id: input.path.id });
 *   return ctx.resolve(Users).find(input.path.id);
 * })
 * ```
 */
export interface Context extends Resolver {
  readonly caller: Caller | undefined;
  readonly endpoint: Operation;
  readonly log: Log;
}

/** The members that an entry of the log adds to its message. */
export interface LogData {
  readonly [name: string]: unknown;
}

/** A level of the log, from the least to the most severe. */
export type LogLevel = "debug" | "info" | "warn" | "error";

/**
 * The log of an API: the interface of the provider under `LogContract`.
 * Each method writes one entry at its level: a message, and the data that
 * says more of it.
 *
 * ```ts
 * log.info("user created", { id });
 * log.error("the mail did not send", { error });
 * ```
 */
export type Log = {
  readonly [L in LogLevel]: (message: string, data?: LogData) => void;
};

/**
 * The context of a call of an endpoint that requires a caller: one with
 * `withAuth` or `withScopes`. The core answers with a 401 before the
 * handler when the request has none, so `caller` is always there.
 */
export interface AuthContext extends Context {
  readonly caller: Caller;
}

/** The context of a handler: with a caller when the endpoint requires one. */
export type ContextOf<A extends boolean> = A extends true
  ? AuthContext
  : Context;

/**
 * The handler of an endpoint, typed by its validators and by whether the
 * endpoint requires a caller.
 */
export type Handler<I, O extends z.ZodType, A extends boolean = false> = (
  ctx: ContextOf<A>,
  input: InputOf<I>,
) => OutputOf<O>;

/**
 * The handler of an endpoint with its validators erased. The core and the kit
 * hold handlers of every shape under this type.
 */
// oxlint-disable-next-line typescript/no-explicit-any -- the erased form takes any context and any input
export type AnyHandler = (ctx: any, input: any) => unknown;

/**
 * What the class of an exception says of it. {@link ExceptionClass} holds each
 * member as a static, so the kit documents an exception and the core matches
 * one with no instance of it.
 */
export interface ExceptionSpec {
  /** The name of the exception, unique in an API. */
  readonly code: string;

  /** The HTTP status of the response. */
  readonly status: number;

  /** The summary of the exception. The default is the reason phrase of the status. */
  readonly title: string;

  /** The URI reference of the problem type. The default is `about:blank`. */
  readonly type: string;

  /** The validator of the members that the exception adds to the problem. */
  readonly extensions: z.ZodObject | undefined;

  /** The validator of the headers that the exception adds to the response. */
  readonly headers?: z.ZodObject | undefined;
}

/** The options of `defineException`. */
export interface ExceptionOptions<
  X extends z.ZodObject | undefined = undefined,
  H extends z.ZodObject | undefined = undefined,
> {
  /** The summary of the exception. The default is the reason phrase of the status. */
  title?: string;

  /**
   * The URI reference of the problem type, for an API that documents each
   * one at a URI. The default is `about:blank`.
   */
  type?: string;

  /**
   * The validator of the members that the exception adds to the problem. A
   * member cannot have the name of one that RFC 9457 defines, or `code`.
   */
  extensions?: X;

  /**
   * The validator of the headers that the exception adds to the response, each
   * by its name in lower case: the `allow` of a 405, the `retry-after` of
   * a 429. The OpenAPI document lists each one under the response, and a
   * throw gives each one that the validator requires.
   */
  headers?: H;
}

/** Whether every member of the input of a validator is optional. */
type Loose<V extends z.ZodObject> =
  Record<never, never> extends z.input<V> ? true : false;

/**
 * The arguments of the constructor of an exception: the extensions, when the
 * class has them, then the headers, when it has them, then the detail.
 * The extensions and the headers are optional when every member of them
 * is, and no required argument follows.
 */
export type ExceptionArgs<
  X extends z.ZodObject | undefined,
  H extends z.ZodObject | undefined = undefined,
> = X extends z.ZodObject
  ? H extends z.ZodObject
    ? Loose<H> extends true
      ? Loose<X> extends true
        ? [extensions?: z.input<X>, headers?: z.input<H>, detail?: string]
        : [extensions: z.input<X>, headers?: z.input<H>, detail?: string]
      : [extensions: z.input<X>, headers: z.input<H>, detail?: string]
    : Loose<X> extends true
      ? [extensions?: z.input<X>, detail?: string]
      : [extensions: z.input<X>, detail?: string]
  : H extends z.ZodObject
    ? Loose<H> extends true
      ? [headers?: z.input<H>, detail?: string]
      : [headers: z.input<H>, detail?: string]
    : [detail?: string];

/** The class of an exception: what `defineException` returns. */
export type ExceptionClass<
  C extends string = string,
  X extends z.ZodObject | undefined = z.ZodObject | undefined,
  H extends z.ZodObject | undefined = z.ZodObject | undefined,
> = ExceptionSpec & {
  readonly code: C;
  readonly extensions: X;
  readonly headers: H;
  new (...args: ExceptionArgs<X, H>): ApiaryException;
};

/**
 * A problem details object, as RFC 9457 defines it: the body of an exception
 * response. `code` and every other member are extensions.
 */
export interface Problem {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail?: string;
  readonly instance?: string;
  readonly code: string;
  readonly [extension: string]: unknown;
}

/**
 * An extension of the OpenAPI operation. The kit merges it over the operation
 * that it infers from the definition. `operationId` replaces the inferred id.
 * Every other member merges by key, and an array replaces the inferred one.
 */
export interface Spec {
  operationId?: string;
  summary?: string;
  description?: string;
  deprecated?: boolean;
  [key: string]: unknown;
}

/**
 * The definition of an endpoint. The builder fills it. The kit reads it to
 * write the OpenAPI document. The core reads it to run the call. `handler`
 * is set when `handle` ran.
 */
export interface Definition<
  M extends Method = Method,
  R extends Route = Route,
  I extends BodyValidators = BodyValidators,
  O extends z.ZodType = z.ZodType,
  H extends boolean = boolean,
  A extends boolean = boolean,
> {
  readonly method: M;
  readonly route: R;
  readonly input: I;
  readonly output: O;
  readonly status: number;
  readonly exceptions: readonly ExceptionSpec[];
  readonly auth: boolean;
  readonly scopes: readonly string[];
  readonly tags: readonly string[];
  readonly spec: Spec;
  readonly handler: H extends true ? Handler<I, O, A> : undefined;
}

/**
 * An endpoint under construction, or complete. Each method returns a new
 * endpoint and leaves this one as it is. `handle` sets the handler. The
 * other methods set metadata, before or after `handle`. The definition is
 * under {@link DEFINITION}.
 *
 * `withAuth` and `withScopes` make the endpoint require a caller. A handler
 * that `handle` takes after one of them gets a context whose `caller` is
 * always there.
 */
export interface Endpoint<
  M extends Method = Method,
  R extends Route = Route,
  I extends BodyValidators = BodyValidators,
  O extends z.ZodType = z.ZodType,
  H extends boolean = boolean,
  A extends boolean = boolean,
> {
  readonly [DEFINITION]: Definition<M, R, I, O, H, A>;

  /** Sets the handler. The handler returns a value that `output` accepts. */
  handle(handler: Handler<I, O, A>): Endpoint<M, R, I, O, true, A>;

  /**
   * Requires a caller, with no scope. The core answers with a 401 for a
   * request with none. The kit lists the scheme under `security`.
   */
  withAuth(): Endpoint<M, R, I, O, H, true>;

  /**
   * Sets the scopes that a caller needs, and so requires a caller. The core
   * answers with a 401 for a request with none, and with a 403 for a caller
   * without the scopes. The kit lists them under `security`. A scope is a
   * member of the {@link Vocabulary} of the API, when the API declares one.
   */
  withScopes(...scopes: Scope[]): Endpoint<M, R, I, O, H, true>;

  /** Sets the OpenAPI tags. */
  withTags(...tags: string[]): Endpoint<M, R, I, O, H, A>;

  /** Sets the success status. The default is 200, and 201 for `POST`. */
  withStatus(status: number): Endpoint<M, R, I, O, H, A>;

  /**
   * Declares the exceptions that the endpoint may answer with: the classes that
   * `apiary.exception` makes. The kit lists each one under `responses`. The core
   * answers with a 500 for an error that is not among them. A class takes
   * the place of an earlier one with its code.
   */
  withExceptions(...exceptions: ExceptionSpec[]): Endpoint<M, R, I, O, H, A>;

  /** Extends the OpenAPI operation. */
  withSpec(spec: Spec): Endpoint<M, R, I, O, H, A>;
}

/** A definition with its validators erased. The core and the kit read this form. */
export interface AnyDefinition {
  readonly method: Method;
  readonly route: Route;
  readonly input: BodyValidators;
  readonly output: z.ZodType;
  readonly status: number;
  readonly exceptions: readonly ExceptionSpec[];
  readonly auth: boolean;
  readonly scopes: readonly string[];
  readonly tags: readonly string[];
  readonly spec: Spec;
  readonly handler: AnyHandler | undefined;
}

/** An endpoint of any shape. Every `Endpoint` satisfies it. */
export interface AnyEndpoint {
  readonly [DEFINITION]: AnyDefinition;
}

/**
 * A provider of an API: a class that names the contract it fills. A file
 * under `providers/` exports one by default, and the build takes it from
 * there. The static `contract` is the contract. The static `perLifetime` is the
 * switch of how long it lives, as for any class of the container: absent or
 * `false`, a singleton; `true`, one for each call.
 *
 * ```ts
 * export default class SystemClock implements Clock {
 *   static readonly contract = ClockContract;
 *
 *   now(): Date {
 *     return new Date();
 *   }
 * }
 * ```
 */
export type ContractedProvider<T = unknown> = ProviderClass<T, Context> & {
  readonly contract: Contract<T>;
};

/** A provider of any shape. Every {@link ContractedProvider} satisfies it. */
// oxlint-disable-next-line typescript/no-explicit-any -- the erased form takes any context
export type AnyProvider = (abstract new (ctx: any) => unknown) & {
  readonly contract: Contract<unknown>;
  readonly perLifetime?: boolean;
};

/**
 * One endpoint as the manifest lists it. The members are data, with no
 * validators and no handler, so a framework integration can read them at
 * build time and register a route without a load of the endpoint.
 */
export interface ManifestEntry {
  readonly id: string;
  readonly method: Method;
  readonly route: Route;
  readonly status: number;
  readonly scopes: readonly string[];
  readonly tags: readonly string[];
}

/**
 * What `apiary build` writes as `manifest.json`: every endpoint of the
 * package, in id order. The route module of an entry is `routes/<id>.mjs`.
 */
export interface Manifest {
  readonly endpoints: readonly ManifestEntry[];

  /**
   * The key of each contract that the providers of the package fill, in key
   * order: those of its presets and its own. Present when the build wrote a
   * providers module: `providers.mjs`.
   */
  readonly providers?: readonly string[];

  /**
   * The key of each contract of the package, in key order: those of its
   * presets and its own. Present when the build wrote a contracts module:
   * `contracts.mjs`.
   */
  readonly contracts?: readonly string[];

  /**
   * The code of each exception class of the package, in code order: those of
   * its presets and its own. Present when the build wrote an exceptions module:
   * `exceptions.mjs`.
   */
  readonly exceptions?: readonly string[];

  /** Whether the build wrote a types module: `types.d.mts`. */
  readonly types?: boolean;
}

/** A route module: its default export is the endpoint. */
export interface RouteModule<E extends AnyEndpoint = AnyEndpoint> {
  readonly default: E;
}

/**
 * One endpoint of a bundle: its manifest entry, and `load`, which imports
 * its route module. Nothing of the endpoint loads before the first `load`.
 */
export interface BundleEntry<
  E extends AnyEndpoint = AnyEndpoint,
> extends ManifestEntry {
  load(): Promise<RouteModule<E>>;
}

/**
 * What `apiary build` writes as the default export of the package: each
 * endpoint by operation id, as data and a loader. A server with no build
 * step registers one lazy route for each entry.
 */
export interface Bundle {
  readonly endpoints: { readonly [id: string]: BundleEntry };

  /**
   * The providers of the package: those of its presets, in the order of the
   * config, then its own. `makeApiary` provides each class to its container
   * in that order, so a later class takes the contract of an earlier one.
   */
  readonly providers?: readonly AnyProvider[];

  /**
   * The key of each contract of the package: those of its presets and its
   * own. The engine of the API checks that a class fills each one.
   */
  readonly contracts?: readonly string[];
}

/** The value that validates as the output of an endpoint. */
export type OutputOfEndpoint<E extends AnyEndpoint> = z.output<
  E[typeof DEFINITION]["output"]
>;
