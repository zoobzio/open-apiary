import { describe, it, expect, expectTypeOf } from "vitest";
import { z } from "zod";

import { DEFINITION, PROBLEM } from "../src/constant";
import { apiary } from "../src/endpoint";
import {
  ApiaryError,
  BadGatewayError,
  defineError,
  errorsOf,
  ForbiddenError,
  InternalError,
  InvalidInputError,
  isApiaryError,
  isErrorClass,
  MethodNotAllowedError,
  NotFoundError,
  problemOf,
  TooManyRequestsError,
  UnauthorizedError,
} from "../src/error";
import { Id, User } from "./fixture";

class UserNotFound extends defineError("user_not_found", 404, {
  extensions: z.object({ id: z.string() }),
}) {}

describe("defineError", () => {
  it("makes a class that holds the code, the status, the title, and the type", () => {
    expect(UserNotFound.code).toBe("user_not_found");
    expect(UserNotFound.status).toBe(404);
    expect(UserNotFound.title).toBe("Not Found");
    expect(UserNotFound.type).toBe("about:blank");
    expect(UserNotFound.extensions).toBeInstanceOf(z.ZodObject);
    expect(NotFoundError.extensions).toBeUndefined();
  });

  it("takes a title and a type from the options", () => {
    const Quota = defineError("quota_exceeded", 429, {
      title: "Quota Exceeded",
      type: "https://example.com/problems/quota",
    });
    expect(Quota.title).toBe("Quota Exceeded");
    expect(Quota.type).toBe("https://example.com/problems/quota");
  });

  it("titles a status with no reason phrase after the status", () => {
    expect(defineError("odd", 499).title).toBe("Status 499");
  });

  it("takes the headers after the extensions, and before the detail", () => {
    class Busy extends defineError("busy", 429, {
      extensions: z.object({ queue: z.string() }),
      headers: z.object({ "retry-after": z.string() }),
    }) {}
    expect(Busy.headers).toBeInstanceOf(z.ZodObject);
    expect(NotFoundError.headers).toBeUndefined();
    expectTypeOf(Busy).constructorParameters.toEqualTypeOf<
      [
        extensions: { queue: string },
        headers: { "retry-after": string },
        detail?: string,
      ]
    >();
    expect(
      new Busy({ queue: "a" }, { "retry-after": "5" }, "wait"),
    ).toMatchObject({
      extensions: { queue: "a" },
      headers: { "retry-after": "5" },
      detail: "wait",
    });
  });

  it("requires the headers that the class requires, and no other", () => {
    expectTypeOf(TooManyRequestsError).constructorParameters.toEqualTypeOf<
      [headers: { "retry-after": string }, detail?: string]
    >();
    expectTypeOf(UnauthorizedError).constructorParameters.toEqualTypeOf<
      [headers?: { "www-authenticate"?: string | undefined }, detail?: string]
    >();
    expect(
      new MethodNotAllowedError({ allow: "GET" }, "read only"),
    ).toMatchObject({
      status: 405,
      headers: { allow: "GET" },
      detail: "read only",
    });
    expect(new UnauthorizedError()).toMatchObject({
      headers: {},
      detail: undefined,
    });
    expect(new NotFoundError("gone")).toMatchObject({
      headers: {},
      detail: "gone",
    });
  });

  it("is what `apiary.error` is", () => {
    expect(apiary.error).toBe(defineError);
  });

  it("types the code and the arguments of the constructor", () => {
    expectTypeOf(UserNotFound.code).toEqualTypeOf<"user_not_found">();
    expectTypeOf(UserNotFound).constructorParameters.toEqualTypeOf<
      [extensions: { id: string }, detail?: string]
    >();
    expectTypeOf(NotFoundError).constructorParameters.toEqualTypeOf<
      [detail?: string]
    >();
    expectTypeOf(ForbiddenError).constructorParameters.toEqualTypeOf<
      [extensions?: { scopes?: string[] | undefined }, detail?: string]
    >();
  });
});

describe("an error", () => {
  it("carries what its class says, the detail, and the extensions", () => {
    const error = new UserNotFound({ id: "42" }, "no user with id 42");
    expect(error.code).toBe("user_not_found");
    expect(error.status).toBe(404);
    expect(error.title).toBe("Not Found");
    expect(error.type).toBe("about:blank");
    expect(error.detail).toBe("no user with id 42");
    expect(error.message).toBe("no user with id 42");
    expect(error.extensions).toEqual({ id: "42" });
  });

  it("has the title as its message when the throw gives no detail", () => {
    const error = new NotFoundError();
    expect(error.detail).toBeUndefined();
    expect(error.message).toBe("Not Found");
    expect(error.extensions).toEqual({});
  });

  it("takes the detail alone when its class has no extensions", () => {
    expect(new NotFoundError("no such user").detail).toBe("no such user");
  });

  it("has no extensions when its class makes them optional and the throw gives none", () => {
    expect(new ForbiddenError().extensions).toEqual({});
  });

  it("is named after the class", () => {
    expect(new UserNotFound({ id: "42" }).name).toBe("UserNotFound");
    expect(new BadGatewayError().name).toBe("BadGatewayError");
  });

  it("is an Error and an ApiaryError", () => {
    const error = new UserNotFound({ id: "42" });
    expect(error).toBeInstanceOf(UserNotFound);
    expect(error).toBeInstanceOf(ApiaryError);
    expect(error).toBeInstanceOf(Error);
    expect(error.stack).toBeDefined();
  });
});

describe("isApiaryError", () => {
  it("holds for an error of a class", () => {
    expect(isApiaryError(new NotFoundError())).toBe(true);
  });

  it("holds for an error that another copy of the package made", () => {
    const foreign = Object.assign(new Error("no"), { [PROBLEM]: true });
    expect(isApiaryError(foreign)).toBe(true);
  });

  it("fails for any other value", () => {
    expect(isApiaryError(new Error("boom"))).toBe(false);
    expect(isApiaryError({ status: 404 })).toBe(false);
    expect(isApiaryError(null)).toBe(false);
    expect(isApiaryError("not_found")).toBe(false);
  });
});

describe("isErrorClass", () => {
  it("holds for a class of an error and fails for any other value", () => {
    expect(isErrorClass(NotFoundError)).toBe(true);
    expect(isErrorClass(UserNotFound)).toBe(true);
    expect(isErrorClass(Error)).toBe(false);
    expect(isErrorClass({ 404: z.object({}) })).toBe(false);
    expect(isErrorClass(new NotFoundError())).toBe(false);
  });
});

describe("problemOf", () => {
  it("makes the members of RFC 9457, then the code, then the extensions", () => {
    const problem = problemOf(new UserNotFound({ id: "42" }, "no user 42"));
    expect(problem).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      detail: "no user 42",
      code: "user_not_found",
      id: "42",
    });
    expect(Object.keys(problem)).toEqual([
      "type",
      "title",
      "status",
      "detail",
      "code",
      "id",
    ]);
  });

  it("leaves out the detail when the throw gave none", () => {
    expect(problemOf(new NotFoundError())).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      code: "not_found",
    });
  });

  it("never lets an extension replace a member", () => {
    const Sly = defineError("sly", 409, {
      extensions: z.object({ status: z.number(), code: z.string() }),
    });
    const problem = problemOf(new Sly({ status: 200, code: "fine" }));
    expect(problem.status).toBe(409);
    expect(problem.code).toBe("sly");
  });

  it("sends the extensions that the caller gives in place of those of the error", () => {
    const error = new UserNotFound({ id: "42" });
    expect(problemOf(error, { id: "parsed" }).id).toBe("parsed");
  });
});

describe("errorsOf", () => {
  const codes = (endpoint: Parameters<typeof errorsOf>[0]) =>
    errorsOf(endpoint).map(({ code }) => code);

  it("is empty for an endpoint with no validator, no scope, and no error", () => {
    expect(codes(apiary.GET("/users", {}, User)[DEFINITION])).toEqual([]);
  });

  it("has the invalid input for an endpoint with a validator", () => {
    const endpoint = apiary.GET("/users/{id}", { path: Id }, User);
    expect(errorsOf(endpoint[DEFINITION])).toEqual([InvalidInputError]);
  });

  it("has the unauthorized for an endpoint that requires a caller", () => {
    const endpoint = apiary.GET("/me", {}, User).withAuth();
    expect(errorsOf(endpoint[DEFINITION])).toEqual([UnauthorizedError]);
  });

  it("has the unauthorized and the forbidden for an endpoint with scopes", () => {
    const endpoint = apiary.GET("/users", {}, User).withScopes("users:read");
    expect(errorsOf(endpoint[DEFINITION])).toEqual([
      UnauthorizedError,
      ForbiddenError,
    ]);
  });

  it("lists the implicit errors, then the declared ones", () => {
    const endpoint = apiary
      .GET("/users/{id}", { path: Id }, User)
      .withScopes("users:read")
      .withErrors(UserNotFound, BadGatewayError);
    expect(codes(endpoint[DEFINITION])).toEqual([
      "invalid_input",
      "unauthorized",
      "forbidden",
      "user_not_found",
      "bad_gateway",
    ]);
  });

  it("lets a declared class take the place of an implicit one with its code", () => {
    class Mine extends defineError("forbidden", 403, { title: "No" }) {}
    const endpoint = apiary
      .GET("/users", {}, User)
      .withScopes("users:read")
      .withErrors(Mine);
    expect(errorsOf(endpoint[DEFINITION])).toEqual([UnauthorizedError, Mine]);
  });
});

describe("the stock errors", () => {
  it("have the status and the code of their name", () => {
    expect([InternalError.status, InternalError.code]).toEqual([
      500,
      "internal_error",
    ]);
    expect([BadGatewayError.status, BadGatewayError.code]).toEqual([
      502,
      "bad_gateway",
    ]);
    expect([InvalidInputError.status, InvalidInputError.code]).toEqual([
      400,
      "invalid_input",
    ]);
  });
});
