import type { AnyDefinition, Method, Route } from "./types";

/** Turns a string into PascalCase: `user-posts` becomes `UserPosts`. */
export const pascal = (value: string): string => {
  return value
    .split(/[^A-Za-z0-9]+/)
    .filter((part) => part !== "")
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
};

/**
 * Derives the operation id of an endpoint from its method and route. The id
 * is the method in lower case, then each segment of the route in PascalCase.
 * A parameter segment becomes `By` and the name. The root route becomes
 * `Root`.
 *
 * - `GET /users` is `getUsers`.
 * - `GET /users/{id}` is `getUsersById`.
 * - `POST /users/{id}/posts` is `postUsersByIdPosts`.
 *
 * `withSpec({ operationId })` replaces the derived id. {@link operationId}
 * applies that rule.
 */
export const identify = (method: Method, route: Route): string => {
  const segments = route
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => {
      const param = /^\{(.+)\}$/.exec(segment);
      return param?.[1] !== undefined
        ? `By${pascal(param[1])}`
        : pascal(segment);
    });
  return method.toLowerCase() + (segments.join("") || "Root");
};

/**
 * Returns the operation id of a definition: the `operationId` of its spec
 * when it sets one, else the id that {@link identify} derives. The kit names
 * the route module of an endpoint with it, and the core reports it in the
 * context of a call, so the two always agree.
 */
export const operationId = (definition: AnyDefinition): string => {
  const set = definition.spec.operationId;
  return typeof set === "string" && set !== ""
    ? set
    : identify(definition.method, definition.route);
};
