import type { AnyEndpoint, Bundle, BundleEntry } from "@open-apiary/schema";
import type { User } from "./fixture";

import {
  ConflictException,
  DEFINITION,
  ForbiddenException,
  TooManyRequestsException,
  UnauthorizedException,
  apiary as define,
  operationId,
} from "@open-apiary/schema";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import {
  InvalidExtensionsError,
  InvalidHeadersError,
  InvalidOutputError,
  InvalidRouteModuleError,
  UndeclaredExceptionError,
  UnknownEndpointError,
} from "../src/error";
import { makeApiary } from "../src/factory";
import {
  UserNotFound,
  anonymous,
  caller,
  createUser,
  getUser,
  whoami,
} from "./fixture";

/** Makes the bundle entry of an endpoint, as `apiary build` writes it. */
const entryOf = <E extends AnyEndpoint>(endpoint: E): BundleEntry<E> => {
  const { method, route, status, scopes, tags } = endpoint[DEFINITION];
  return {
    id: operationId(endpoint[DEFINITION]),
    method,
    route,
    status,
    scopes,
    tags,
    load: () => Promise.resolve({ default: endpoint }),
  };
};

const bundle = {
  endpoints: {
    getUsersById: entryOf(getUser),
    getWhoami: entryOf(whoami),
    postUsers: entryOf(createUser),
  },
};

const DOCUMENT = { openapi: "3.1.0" };

/** Returns the error that a promise rejects with. */
const rejection = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
};

describe("the endpoints of a service", () => {
  it("lists the data of each entry, in the order of the bundle, with no loader", () => {
    const apiary = makeApiary(bundle);
    expect(apiary.endpoints).toEqual([
      {
        id: "getUsersById",
        method: "GET",
        route: "/users/{id}",
        status: 200,
        scopes: ["users:read"],
        tags: ["users"],
      },
      {
        id: "getWhoami",
        method: "GET",
        route: "/whoami",
        status: 200,
        scopes: [],
        tags: [],
      },
      {
        id: "postUsers",
        method: "POST",
        route: "/users",
        status: 202,
        scopes: ["users:write", "users:read"],
        tags: [],
      },
    ]);
  });

  it("returns the data of one endpoint", () => {
    const apiary = makeApiary(bundle);
    expect(apiary.endpoint("postUsers")).toEqual(apiary.endpoints[2]);
  });

  it("throws for an id that the bundle lacks", () => {
    const apiary = makeApiary<Bundle>(bundle);
    expect(() => apiary.endpoint("nope")).toThrow(UnknownEndpointError);
    expect(() => apiary.endpoint("toString")).toThrow(UnknownEndpointError);
  });

  it("holds the document of the options", () => {
    expect(makeApiary(bundle).document).toBeUndefined();
    expect(makeApiary(bundle, { document: DOCUMENT }).document).toBe(DOCUMENT);
  });
});

describe("load", () => {
  it("loads nothing before the first call, and each endpoint once", async () => {
    const load = vi.fn(bundle.endpoints.getWhoami.load);
    const apiary = makeApiary({
      endpoints: { getWhoami: { ...bundle.endpoints.getWhoami, load } },
    });
    void apiary.endpoints;
    apiary.endpoint("getWhoami");
    expect(load).not.toHaveBeenCalled();

    const all = await Promise.all([
      apiary.load("getWhoami"),
      apiary.load("getWhoami"),
    ]);
    expect(all).toEqual([whoami, whoami]);
    await apiary.invoke("getWhoami", {}, anonymous);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("types the endpoint from the entry", async () => {
    const apiary = makeApiary(bundle);
    expectTypeOf(await apiary.load("getUsersById")).toEqualTypeOf<
      typeof getUser
    >();
  });

  it("loads again at the next call when a load failed", async () => {
    const load = vi
      .fn(bundle.endpoints.getWhoami.load)
      .mockRejectedValueOnce(new Error("no module"));
    const apiary = makeApiary({
      endpoints: { getWhoami: { ...bundle.endpoints.getWhoami, load } },
    });
    const error = await rejection(apiary.load("getWhoami"));
    expect(error).toEqual(new Error("no module"));
    expect(await apiary.load("getWhoami")).toBe(whoami);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("rejects for an id that the bundle lacks", async () => {
    const apiary = makeApiary<Bundle>(bundle);
    const error = await rejection(apiary.load("nope"));
    expect(error).toBeInstanceOf(UnknownEndpointError);
    expect((error as UnknownEndpointError).id).toBe("nope");
  });

  it("rejects for a route module with no endpoint", async () => {
    const apiary = makeApiary<Bundle>({
      endpoints: {
        getWhoami: {
          ...bundle.endpoints.getWhoami,
          load: () => Promise.resolve({ default: {} } as never),
        },
      },
    });
    const error = await rejection(apiary.load("getWhoami"));
    expect(error).toBeInstanceOf(InvalidRouteModuleError);
    expect((error as InvalidRouteModuleError).id).toBe("getWhoami");
  });
});

describe("invoke", () => {
  it("answers with the status and the typed body", async () => {
    const apiary = makeApiary(bundle);
    const result = await apiary.invoke(
      "getUsersById",
      { path: { id: "42" } },
      caller,
    );
    expect(result).toEqual({
      status: 200,
      body: { id: "42", name: "user-42" },
    });
    expectTypeOf(result.body).toEqualTypeOf<z.output<typeof User>>();
  });

  it("throws the exceptions of the call", async () => {
    const apiary = makeApiary(bundle);
    const error = await rejection(
      apiary.invoke("getUsersById", { path: { id: "42" } }, anonymous),
    );
    expect(error).toBeInstanceOf(ForbiddenException);
  });

  it("decides the scopes with the `authorize` of the service", async () => {
    const authorize = vi.fn(() => true);
    const apiary = makeApiary(bundle, { authorize });
    const result = await apiary.invoke(
      "getUsersById",
      { path: { id: "42" } },
      anonymous,
    );
    expect(result.status).toBe(200);
    expect(authorize).toHaveBeenCalledWith(anonymous, ["users:read"]);
  });
});

describe("respond", () => {
  it("answers with the status and the body of a success", async () => {
    const apiary = makeApiary(bundle);
    const result = await apiary.respond(
      "postUsers",
      { body: { name: "Ada" } },
      { scopes: ["users:read", "users:write"] },
    );
    expect(result).toEqual({
      status: 202,
      body: { id: "new-10-none", name: "Ada" },
    });
  });

  it("answers with the problem of an exception that the endpoint declares", async () => {
    const apiary = makeApiary(bundle);
    expect(
      await apiary.respond("getUsersById", { path: { id: "missing" } }, caller),
    ).toEqual({
      status: 404,
      body: {
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: "no such user",
        code: "user_not_found",
        id: "missing",
      },
      headers: { "content-type": "application/problem+json" },
    });
  });

  it("answers with a 403 for a caller without the scopes of the endpoint", async () => {
    const apiary = makeApiary(bundle);
    expect(
      await apiary.respond("getUsersById", { path: { id: "42" } }, anonymous),
    ).toEqual({
      status: 403,
      body: {
        type: "about:blank",
        title: "Forbidden",
        status: 403,
        detail: "the caller lacks a scope of: users:read",
        code: "forbidden",
        scopes: ["users:read"],
      },
      headers: { "content-type": "application/problem+json" },
    });
  });

  it("answers with a 401 for a request with no caller, and the challenge of the options", async () => {
    const plain = makeApiary(bundle);
    expect(
      await plain.respond("getUsersById", { path: { id: "42" } }, undefined),
    ).toEqual({
      status: 401,
      body: {
        type: "about:blank",
        title: "Unauthorized",
        status: 401,
        detail: "the request has no caller",
        code: "unauthorized",
      },
      headers: { "content-type": "application/problem+json" },
    });
    const challenging = makeApiary(bundle, { challenge: 'Bearer realm="api"' });
    const result = await challenging.respond(
      "getUsersById",
      { path: { id: "42" } },
      undefined,
    );
    expect(result.headers).toEqual({
      "content-type": "application/problem+json",
      "www-authenticate": 'Bearer realm="api"',
    });
    // No other status carries the challenge.
    const forbidden = await challenging.respond(
      "getUsersById",
      { path: { id: "42" } },
      anonymous,
    );
    expect(forbidden.headers).toEqual({
      "content-type": "application/problem+json",
    });
  });

  it("answers with a 400 for an input that fails its validator", async () => {
    const apiary = makeApiary(bundle);
    const invalid = await apiary.respond("getUsersById", {}, caller);
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({
      type: "about:blank",
      title: "Bad Request",
      status: 400,
      code: "invalid_input",
      errors: [{ in: "path", pointer: "#/id" }],
    });
  });

  it("calls no `onError` for an exception that the endpoint may answer with", async () => {
    const onError = vi.fn();
    const apiary = makeApiary(bundle, { onError });
    await apiary.respond("getUsersById", { path: { id: "missing" } }, caller);
    await apiary.respond("getUsersById", { path: { id: "42" } }, anonymous);
    await apiary.respond("getUsersById", {}, caller);
    expect(onError).not.toHaveBeenCalled();
  });
});

/** The answer for an error that the endpoint does not declare. */
const INTERNAL = {
  status: 500,
  body: {
    type: "about:blank",
    title: "Internal Server Error",
    status: 500,
    code: "internal_error",
  },
  headers: { "content-type": "application/problem+json" },
};

describe("respond, for an error that the endpoint does not declare", () => {
  /** Makes a service over one endpoint, with an `onError` that records. */
  const over = (endpoint: AnyEndpoint) => {
    const onError = vi.fn();
    const apiary = makeApiary<Bundle>(
      { endpoints: { getIt: { ...entryOf(endpoint), id: "getIt" } } },
      { onError },
    );
    return { apiary, onError };
  };

  it("answers with a 500 that says nothing of an error that is no ApiaryException", async () => {
    const boom = new Error("boom");
    const { apiary, onError } = over(
      define.GET("/it", {}, z.string()).handle(() => {
        throw boom;
      }),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
    expect(onError).toHaveBeenCalledExactlyOnceWith(boom, {
      id: "getIt",
      caller: anonymous,
    });
  });

  it("answers with a 500 for an ApiaryException that the endpoint does not declare", async () => {
    const { apiary, onError } = over(
      define.GET("/it", {}, z.string()).handle(() => {
        throw new ConflictException("taken");
      }),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
    const reported = onError.mock.calls[0]?.[0] as UndeclaredExceptionError;
    expect(reported).toBeInstanceOf(UndeclaredExceptionError);
    expect(reported.id).toBe("getIt");
    expect(reported.cause).toBeInstanceOf(ConflictException);
    expect(reported.message).toContain('"conflict" (409)');
    expect(reported.message).toContain(".withExceptions()");
  });

  it("answers with a 500 for a forbidden that an endpoint with no scopes throws", async () => {
    const { apiary, onError } = over(
      define.GET("/it", {}, z.string()).handle(() => {
        throw new ForbiddenException({}, "not yours");
      }),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(UndeclaredExceptionError);
  });

  it("answers with the exception when the endpoint declares it", async () => {
    const { apiary, onError } = over(
      define
        .GET("/it", {}, z.string())
        .handle(() => {
          throw new ForbiddenException({}, "not yours");
        })
        .withExceptions(ForbiddenException),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toMatchObject({
      status: 403,
      body: { code: "forbidden", detail: "not yours" },
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it("sends the headers that the class of the exception declares", async () => {
    const { apiary } = over(
      define
        .GET("/it", {}, z.string())
        .handle(() => {
          throw new TooManyRequestsException(
            { "retry-after": "30" },
            "slow down",
          );
        })
        .withExceptions(TooManyRequestsException),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual({
      status: 429,
      body: {
        type: "about:blank",
        title: "Too Many Requests",
        status: 429,
        detail: "slow down",
        code: "too_many_requests",
      },
      headers: {
        "retry-after": "30",
        "content-type": "application/problem+json",
      },
    });
  });

  it("sends the challenge of a throw in place of the one of the options", async () => {
    const answer = async (headers: { "www-authenticate"?: string }) => {
      const endpoint = define
        .GET("/it", {}, z.string())
        .handle(() => {
          throw new UnauthorizedException(headers, "expired");
        })
        .withExceptions(UnauthorizedException);
      const apiary = makeApiary<Bundle>(
        { endpoints: { getIt: { ...entryOf(endpoint), id: "getIt" } } },
        { challenge: "Bearer" },
      );
      return (await apiary.respond("getIt", {}, anonymous)).headers;
    };
    expect(await answer({})).toMatchObject({ "www-authenticate": "Bearer" });
    expect(
      await answer({ "www-authenticate": 'Bearer error="invalid_token"' }),
    ).toMatchObject({ "www-authenticate": 'Bearer error="invalid_token"' });
  });

  it("answers with a 500 for headers that the class of the exception rejects", async () => {
    const { apiary, onError } = over(
      define
        .GET("/it", {}, z.string())
        .handle(() => {
          throw new TooManyRequestsException({ "retry-after": 30 as never });
        })
        .withExceptions(TooManyRequestsException),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(InvalidHeadersError);
  });

  it("answers with a 500 for extensions that the class of the exception rejects", async () => {
    const { apiary, onError } = over(
      define
        .GET("/it", {}, z.string())
        .handle(() => {
          throw new UserNotFound({ id: 42 as never });
        })
        .withExceptions(UserNotFound),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(InvalidExtensionsError);
  });

  it("answers with what the declared class says, for an exception of another class with its code", async () => {
    class Twin extends define.exception("user_not_found", 410, {
      title: "Elsewhere",
      extensions: z.object({ id: z.string(), extra: z.string() }),
    }) {}
    const { apiary } = over(
      define
        .GET("/it", {}, z.string())
        .handle(() => {
          throw new Twin({ id: "42", extra: "dropped" }, "moved");
        })
        .withExceptions(UserNotFound),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual({
      status: 404,
      body: {
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: "moved",
        code: "user_not_found",
        id: "42",
      },
      headers: { "content-type": "application/problem+json" },
    });
  });

  it("answers with a 500 for an output that fails its validator", async () => {
    const { apiary, onError } = over(
      define.GET("/it", {}, z.string()).handle(() => 42 as never),
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(InvalidOutputError);
  });

  it("answers with a 500 for a route module that fails to load", async () => {
    const onError = vi.fn();
    const gone = new Error("no module");
    const apiary = makeApiary<Bundle>(
      {
        endpoints: {
          getIt: { ...entryOf(whoami), load: () => Promise.reject(gone) },
        },
      },
      { onError },
    );
    expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
    expect(onError.mock.calls[0]?.[0]).toBe(gone);
  });

  it("writes the error to the log of the API when the service has no `onError`", async () => {
    const boom = new Error("boom");
    const apiary = makeApiary<Bundle>({
      endpoints: {
        getIt: entryOf(
          define.GET("/it", {}, z.string()).handle(() => {
            throw boom;
          }),
        ),
      },
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
      expect(log).toHaveBeenCalledOnce();
      expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
        level: "error",
        message: "errors.unhandled",
        endpoint: "getIt",
        error: { name: "Error", message: "boom" },
      });
    } finally {
      log.mockRestore();
    }
  });

  it("answers with the 500 when `onError` throws or rejects", async () => {
    for (const onError of [
      () => {
        throw new Error("the log is down");
      },
      () => Promise.reject(new Error("the log is down")),
    ]) {
      const apiary = makeApiary<Bundle>(
        {
          endpoints: {
            getIt: entryOf(
              define.GET("/it", {}, z.string()).handle(() => {
                throw new Error("boom");
              }),
            ),
          },
        },
        { onError },
      );
      expect(await apiary.respond("getIt", {}, anonymous)).toEqual(INTERNAL);
    }
  });

  it("throws for an id that the bundle lacks", async () => {
    const apiary = makeApiary<Bundle>(bundle);
    await expect(apiary.respond("nope", {}, anonymous)).rejects.toBeInstanceOf(
      UnknownEndpointError,
    );
  });
});
