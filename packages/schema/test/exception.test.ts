import { describe, it, expect, expectTypeOf } from "vitest";
import { z } from "zod";

import { DEFINITION, PROBLEM } from "../src/constant";
import { apiary } from "../src/endpoint";
import {
  ApiaryException,
  BadGatewayException,
  defineException,
  exceptionsOf,
  ForbiddenException,
  InternalException,
  InvalidInputException,
  isApiaryException,
  isExceptionClass,
  MethodNotAllowedException,
  NotFoundException,
  problemOf,
  TooManyRequestsException,
  UnauthorizedException,
} from "../src/exception";
import { Id, User } from "./fixture";

class UserNotFound extends defineException("user_not_found", 404, {
  extensions: z.object({ id: z.string() }),
}) {}

describe("defineException", () => {
  it("makes a class that holds the code, the status, the title, and the type", () => {
    expect(UserNotFound.code).toBe("user_not_found");
    expect(UserNotFound.status).toBe(404);
    expect(UserNotFound.title).toBe("Not Found");
    expect(UserNotFound.type).toBe("about:blank");
    expect(UserNotFound.extensions).toBeInstanceOf(z.ZodObject);
    expect(NotFoundException.extensions).toBeUndefined();
  });

  it("takes a title and a type from the options", () => {
    const Quota = defineException("quota_exceeded", 429, {
      title: "Quota Exceeded",
      type: "https://example.com/problems/quota",
    });
    expect(Quota.title).toBe("Quota Exceeded");
    expect(Quota.type).toBe("https://example.com/problems/quota");
  });

  it("titles a status with no reason phrase after the status", () => {
    expect(defineException("odd", 499).title).toBe("Status 499");
  });

  it("takes the headers after the extensions, and before the detail", () => {
    class Busy extends defineException("busy", 429, {
      extensions: z.object({ queue: z.string() }),
      headers: z.object({ "retry-after": z.string() }),
    }) {}
    expect(Busy.headers).toBeInstanceOf(z.ZodObject);
    expect(NotFoundException.headers).toBeUndefined();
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
    expectTypeOf(TooManyRequestsException).constructorParameters.toEqualTypeOf<
      [headers: { "retry-after": string }, detail?: string]
    >();
    expectTypeOf(UnauthorizedException).constructorParameters.toEqualTypeOf<
      [headers?: { "www-authenticate"?: string | undefined }, detail?: string]
    >();
    expect(
      new MethodNotAllowedException({ allow: "GET" }, "read only"),
    ).toMatchObject({
      status: 405,
      headers: { allow: "GET" },
      detail: "read only",
    });
    expect(new UnauthorizedException()).toMatchObject({
      headers: {},
      detail: undefined,
    });
    expect(new NotFoundException("gone")).toMatchObject({
      headers: {},
      detail: "gone",
    });
  });

  it("is what `apiary.exception` is", () => {
    expect(apiary.exception).toBe(defineException);
  });

  it("types the code and the arguments of the constructor", () => {
    expectTypeOf(UserNotFound.code).toEqualTypeOf<"user_not_found">();
    expectTypeOf(UserNotFound).constructorParameters.toEqualTypeOf<
      [extensions: { id: string }, detail?: string]
    >();
    expectTypeOf(NotFoundException).constructorParameters.toEqualTypeOf<
      [detail?: string]
    >();
    expectTypeOf(ForbiddenException).constructorParameters.toEqualTypeOf<
      [extensions?: { scopes?: string[] | undefined }, detail?: string]
    >();
  });
});

describe("an exception", () => {
  it("carries what its class says, the detail, and the extensions", () => {
    const exception = new UserNotFound({ id: "42" }, "no user with id 42");
    expect(exception.code).toBe("user_not_found");
    expect(exception.status).toBe(404);
    expect(exception.title).toBe("Not Found");
    expect(exception.type).toBe("about:blank");
    expect(exception.detail).toBe("no user with id 42");
    expect(exception.message).toBe("no user with id 42");
    expect(exception.extensions).toEqual({ id: "42" });
  });

  it("has the title as its message when the throw gives no detail", () => {
    const exception = new NotFoundException();
    expect(exception.detail).toBeUndefined();
    expect(exception.message).toBe("Not Found");
    expect(exception.extensions).toEqual({});
  });

  it("takes the detail alone when its class has no extensions", () => {
    expect(new NotFoundException("no such user").detail).toBe("no such user");
  });

  it("has no extensions when its class makes them optional and the throw gives none", () => {
    expect(new ForbiddenException().extensions).toEqual({});
  });

  it("is named after the class", () => {
    expect(new UserNotFound({ id: "42" }).name).toBe("UserNotFound");
    expect(new BadGatewayException().name).toBe("BadGatewayException");
  });

  it("is an Error and an ApiaryException", () => {
    const exception = new UserNotFound({ id: "42" });
    expect(exception).toBeInstanceOf(UserNotFound);
    expect(exception).toBeInstanceOf(ApiaryException);
    expect(exception).toBeInstanceOf(Error);
    expect(exception.stack).toBeDefined();
  });
});

describe("isApiaryException", () => {
  it("holds for an exception of a class", () => {
    expect(isApiaryException(new NotFoundException())).toBe(true);
  });

  it("holds for an exception that another copy of the package made", () => {
    const foreign = Object.assign(new Error("no"), { [PROBLEM]: true });
    expect(isApiaryException(foreign)).toBe(true);
  });

  it("fails for any other value", () => {
    expect(isApiaryException(new Error("boom"))).toBe(false);
    expect(isApiaryException({ status: 404 })).toBe(false);
    expect(isApiaryException(null)).toBe(false);
    expect(isApiaryException("not_found")).toBe(false);
  });
});

describe("isExceptionClass", () => {
  it("holds for a class of an exception and fails for any other value", () => {
    expect(isExceptionClass(NotFoundException)).toBe(true);
    expect(isExceptionClass(UserNotFound)).toBe(true);
    expect(isExceptionClass(Error)).toBe(false);
    expect(isExceptionClass({ 404: z.object({}) })).toBe(false);
    expect(isExceptionClass(new NotFoundException())).toBe(false);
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
    expect(problemOf(new NotFoundException())).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      code: "not_found",
    });
  });

  it("never lets an extension replace a member", () => {
    const Sly = defineException("sly", 409, {
      extensions: z.object({ status: z.number(), code: z.string() }),
    });
    const problem = problemOf(new Sly({ status: 200, code: "fine" }));
    expect(problem.status).toBe(409);
    expect(problem.code).toBe("sly");
  });

  it("sends the extensions that the caller gives in place of those of the exception", () => {
    const exception = new UserNotFound({ id: "42" });
    expect(problemOf(exception, { id: "parsed" }).id).toBe("parsed");
  });
});

describe("exceptionsOf", () => {
  const codes = (endpoint: Parameters<typeof exceptionsOf>[0]) =>
    exceptionsOf(endpoint).map(({ code }) => code);

  it("is empty for an endpoint with no validator, no scope, and no exception", () => {
    expect(codes(apiary.GET("/users", {}, User)[DEFINITION])).toEqual([]);
  });

  it("has the invalid input for an endpoint with a validator", () => {
    const endpoint = apiary.GET("/users/{id}", { path: Id }, User);
    expect(exceptionsOf(endpoint[DEFINITION])).toEqual([InvalidInputException]);
  });

  it("has the unsupported media type for an endpoint with a form", () => {
    const endpoint = apiary.POST("/users", { form: User }, User);
    expect(codes(endpoint[DEFINITION])).toEqual([
      "invalid_input",
      "unsupported_media_type",
    ]);
  });

  it("has the unauthorized for an endpoint that requires a caller", () => {
    const endpoint = apiary.GET("/me", {}, User).withAuth();
    expect(exceptionsOf(endpoint[DEFINITION])).toEqual([UnauthorizedException]);
  });

  it("has the unauthorized and the forbidden for an endpoint with scopes", () => {
    const endpoint = apiary.GET("/users", {}, User).withScopes("users:read");
    expect(exceptionsOf(endpoint[DEFINITION])).toEqual([
      UnauthorizedException,
      ForbiddenException,
    ]);
  });

  it("lists the implicit exceptions, then the declared ones", () => {
    const endpoint = apiary
      .GET("/users/{id}", { path: Id }, User)
      .withScopes("users:read")
      .withExceptions(UserNotFound, BadGatewayException);
    expect(codes(endpoint[DEFINITION])).toEqual([
      "invalid_input",
      "unauthorized",
      "forbidden",
      "user_not_found",
      "bad_gateway",
    ]);
  });

  it("lets a declared class take the place of an implicit one with its code", () => {
    class Mine extends defineException("forbidden", 403, { title: "No" }) {}
    const endpoint = apiary
      .GET("/users", {}, User)
      .withScopes("users:read")
      .withExceptions(Mine);
    expect(exceptionsOf(endpoint[DEFINITION])).toEqual([
      UnauthorizedException,
      Mine,
    ]);
  });
});

describe("the stock exceptions", () => {
  it("have the status and the code of their name", () => {
    expect([InternalException.status, InternalException.code]).toEqual([
      500,
      "internal_error",
    ]);
    expect([BadGatewayException.status, BadGatewayException.code]).toEqual([
      502,
      "bad_gateway",
    ]);
    expect([InvalidInputException.status, InvalidInputException.code]).toEqual([
      400,
      "invalid_input",
    ]);
  });
});
