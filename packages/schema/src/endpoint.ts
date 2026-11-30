import type { z } from "zod";
import type {
  AnyEndpoint,
  AnyServices,
  Binding,
  BodyValidators,
  Definition,
  Endpoint,
  Handler,
  Method,
  PathCheck,
  Route,
  Services,
  Spec,
  ValidatorsOf,
} from "./types";

import { contract } from "@open-apiary/container";

import { DEFAULT_STATUS, DEFINITION, SERVICES } from "./constant";

/**
 * Makes an endpoint over a definition. Each method copies the definition with
 * one change and makes a new endpoint over the copy.
 */
const makeEndpoint = <
  M extends Method,
  R extends Route,
  I extends BodyValidators,
  O extends z.ZodType,
  H extends boolean,
>(
  definition: Definition<M, R, I, O, H>,
): Endpoint<M, R, I, O, H> => {
  const next = <N extends boolean>(
    change: Partial<Definition<M, R, I, O, N>>,
  ): Endpoint<M, R, I, O, N> =>
    makeEndpoint<M, R, I, O, N>({
      ...(definition as unknown as Definition<M, R, I, O, N>),
      ...change,
    });

  return {
    [DEFINITION]: definition,
    handle: (handler: Handler<I, O>) => next<true>({ handler }),
    withScopes: (...scopes: string[]) =>
      next<H>({ scopes: [...definition.scopes, ...scopes] }),
    withTags: (...tags: string[]) =>
      next<H>({ tags: [...definition.tags, ...tags] }),
    withStatus: (status: number) => next<H>({ status }),
    withErrors: (errors: { [status: number]: z.ZodType }) =>
      next<H>({ errors: { ...definition.errors, ...errors } }),
    withSpec: (spec: Spec) =>
      next<H>({ spec: { ...definition.spec, ...spec } }),
  };
};

/**
 * Makes the definition function of one method. The function takes the route,
 * the validators, and the output validator, and returns an endpoint with no
 * handler.
 */
const define =
  <M extends Method>(method: M) =>
  <
    R extends Route,
    I extends ValidatorsOf<M> & PathCheck<R>,
    O extends z.ZodType,
  >(
    route: R,
    input: I,
    output: O,
  ): Endpoint<M, R, I, O, false> =>
    makeEndpoint<M, R, I, O, false>({
      method,
      route,
      input,
      output,
      status: DEFAULT_STATUS[method],
      errors: {},
      scopes: [],
      tags: [],
      spec: {},
      handler: undefined,
    });

/** Makes a set of services over bindings. Each contract has one binding. */
const makeServices = (bindings: readonly Binding[]): Services => ({
  [SERVICES]: bindings,
  provide: (contract, service) =>
    makeServices([
      ...bindings.filter((binding) => binding.contract.key !== contract.key),
      { contract, service },
    ]),
});

/**
 * Makes an empty set of services: the classes that an API ships for its own
 * contracts.
 */
const services = (): Services => makeServices([]);

/**
 * The definition functions, one for each method. Each takes the route, the
 * validators of the input, and the validator of the output. The route is an
 * OpenAPI path: `/users/{id}`. The `path` validator has one member for each
 * parameter of the route. `GET` and `DELETE` take no `body`.
 *
 * ```ts
 * export default apiary
 *   .GET("/users/{id}", { path: z.object({ id: z.uuid() }) }, User)
 *   .handle((_ctx, input) => users.find(input.path.id))
 *   .withScopes("users:read")
 *   .withTags("users");
 * ```
 *
 * `contract` makes the contract of a service: the token that a server
 * registers a class under, and that a handler resolves with `ctx.resolve`.
 *
 * ```ts
 * export interface Users {
 *   find(id: string): User | undefined;
 * }
 * export const Users = apiary.contract<Users>("users");
 * ```
 *
 * `services` makes the set of the classes that the API ships for its own
 * contracts. The file that the `services` of the config names exports one
 * by default. A server gets them with the bundle, and registers a class only
 * for a contract that the set leaves open, or to replace one.
 *
 * ```ts
 * export default apiary.services().provide(Clock, SystemClock);
 * ```
 */
export const apiary = {
  GET: define("GET"),
  POST: define("POST"),
  PUT: define("PUT"),
  PATCH: define("PATCH"),
  DELETE: define("DELETE"),
  contract,
  services,
};

/** Whether a value is an endpoint: an object with a definition under {@link DEFINITION}. */
export const isEndpoint = (value: unknown): value is AnyEndpoint => {
  return typeof value === "object" && value !== null && DEFINITION in value;
};

/** Whether a value is a set of services: an object with bindings under {@link SERVICES}. */
export const isServices = (value: unknown): value is AnyServices => {
  return (
    typeof value === "object" &&
    value !== null &&
    SERVICES in value &&
    Array.isArray(value[SERVICES])
  );
};
