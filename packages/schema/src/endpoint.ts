import type { z } from "zod";
import type {
  AnyEndpoint,
  AnyProvider,
  BodyValidators,
  Definition,
  Endpoint,
  ExceptionSpec,
  Handler,
  Method,
  PathCheck,
  Route,
  Scope,
  Spec,
  ValidatorsOf,
} from "./types";

import type { Contract } from "@open-apiary/container";

import { contract } from "@open-apiary/container";

import { DEFAULT_STATUS, DEFINITION } from "./constant";
import { defineException } from "./exception";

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
  A extends boolean,
>(
  definition: Definition<M, R, I, O, H, A>,
): Endpoint<M, R, I, O, H, A> => {
  const next = <N extends boolean, B extends boolean>(
    change: Partial<Definition<M, R, I, O, N, B>>,
  ): Endpoint<M, R, I, O, N, B> =>
    makeEndpoint<M, R, I, O, N, B>({
      ...(definition as unknown as Definition<M, R, I, O, N, B>),
      ...change,
    });

  return {
    [DEFINITION]: definition,
    handle: (handler: Handler<I, O, A>) => next<true, A>({ handler }),
    withAuth: () => next<H, true>({ auth: true }),
    withScopes: (...scopes: Scope[]) =>
      next<H, true>({ scopes: [...definition.scopes, ...scopes] }),
    withTags: (...tags: string[]) =>
      next<H, A>({ tags: [...definition.tags, ...tags] }),
    withStatus: (status: number) => next<H, A>({ status }),
    withExceptions: (...exceptions: ExceptionSpec[]) =>
      next<H, A>({
        exceptions: [
          ...definition.exceptions.filter(
            (kept) =>
              !exceptions.some((exception) => exception.code === kept.code),
          ),
          ...exceptions.filter(
            (exception, at) =>
              exceptions.findLastIndex(
                (other) => other.code === exception.code,
              ) === at,
          ),
        ],
      }),
    withSpec: (spec: Spec) =>
      next<H, A>({ spec: { ...definition.spec, ...spec } }),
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
  ): Endpoint<M, R, I, O, false, false> =>
    makeEndpoint<M, R, I, O, false, false>({
      method,
      route,
      input,
      output,
      status: DEFAULT_STATUS[method],
      exceptions: [],
      auth: false,
      scopes: [],
      tags: [],
      spec: {},
      handler: undefined,
    });

/**
 * The definition functions, one for each method. Each takes the route, the
 * validators of the input, and the validator of the output. The route is an
 * OpenAPI path: `/users/{id}`. The `path` validator has one member for each
 * parameter of the route. `GET` and `DELETE` take no `body` and no `form`.
 *
 * ```ts
 * export default apiary
 *   .GET("/users/{id}", { path: z.object({ id: z.uuid() }) }, User)
 *   .handle((_ctx, input) => users.find(input.path.id))
 *   .withScopes("users:read")
 *   .withTags("users");
 * ```
 *
 * An endpoint that takes a form names a `form` validator in place of
 * `body`: an object with one member for each field. The request is then a
 * `multipart/form-data` body, or an `application/x-www-form-urlencoded`
 * one when no field is a file. A field arrives as text, so a number needs
 * `z.coerce`, as in a query. A file is a `z.file()`, and a field that
 * repeats is a `z.array()`.
 *
 * ```ts
 * export default apiary
 *   .POST(
 *     "/avatars",
 *     { form: z.object({ name: z.string(), image: z.file() }) },
 *     Avatar,
 *   )
 *   .handle((ctx, input) =>
 *     ctx.resolve(Avatars).store(input.form.name, input.form.image),
 *   );
 * ```
 *
 * `contract` makes the contract of a provider: the token that a provider
 * class names as the contract it fills, and that a handler resolves with
 * `ctx.resolve`.
 *
 * ```ts
 * export const ClockContract = apiary.contract<Clock>("clock");
 * ```
 *
 * `exception` makes the class of an exception that an endpoint declares with
 * `withExceptions` and that a handler throws.
 *
 * ```ts
 * export class UserNotFound extends apiary.exception("user_not_found", 404) {}
 * ```
 */
export const apiary = {
  GET: define("GET"),
  POST: define("POST"),
  PUT: define("PUT"),
  PATCH: define("PATCH"),
  DELETE: define("DELETE"),
  contract,
  exception: defineException,
};

/** Whether a value is an endpoint: an object with a definition under {@link DEFINITION}. */
export const isEndpoint = (value: unknown): value is AnyEndpoint => {
  return typeof value === "object" && value !== null && DEFINITION in value;
};

/** Whether a value is a contract: an object with a key that is not empty. */
export const isContract = (value: unknown): value is Contract<unknown> => {
  return (
    typeof value === "object" &&
    value !== null &&
    "key" in value &&
    typeof value.key === "string" &&
    value.key !== ""
  );
};

/**
 * Whether a value is a provider: a class whose static `contract` is a
 * contract.
 */
export const isProvider = (value: unknown): value is AnyProvider => {
  return (
    typeof value === "function" &&
    "contract" in value &&
    isContract(value.contract)
  );
};
