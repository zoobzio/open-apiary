import type { AnyEndpoint, Bundle, BundleEntry } from "@open-apiary/schema";
import type { User } from "./fixture";

import {
  ApiaryError,
  DEFINITION,
  apiary as define,
  operationId,
} from "@open-apiary/schema";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import {
  ForbiddenError,
  InvalidRouteModuleError,
  UnknownEndpointError,
} from "../src/error";
import { makeApiary } from "../src/factory";
import { anonymous, caller, createUser, getUser, whoami } from "./fixture";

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

  it("throws the errors of the call", async () => {
    const apiary = makeApiary(bundle);
    const error = await rejection(
      apiary.invoke("getUsersById", { path: { id: "42" } }, anonymous),
    );
    expect(error).toBeInstanceOf(ForbiddenError);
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

  it("answers with the status and the body of an ApiaryError", async () => {
    const apiary = makeApiary(bundle);
    expect(
      await apiary.respond("getUsersById", { path: { id: "missing" } }, caller),
    ).toEqual({ status: 404, body: { code: "not_found" } });
    expect(
      await apiary.respond("getUsersById", { path: { id: "42" } }, anonymous),
    ).toEqual({
      status: 403,
      body: { error: "forbidden", scopes: ["users:read"] },
    });
    const invalid = await apiary.respond("getUsersById", {}, caller);
    expect(invalid.status).toBe(400);
  });

  it("answers with the message of an ApiaryError that has no body", async () => {
    const teapot = define.GET("/teapot", {}, z.string()).handle(() => {
      throw new ApiaryError(418, "short and stout");
    });
    const apiary = makeApiary({ endpoints: { getTeapot: entryOf(teapot) } });
    expect(await apiary.respond("getTeapot", {}, anonymous)).toEqual({
      status: 418,
      body: { error: "short and stout" },
    });
  });

  it("passes on an error that is not an ApiaryError", async () => {
    const broken = define.GET("/broken", {}, z.string()).handle(() => {
      throw new Error("boom");
    });
    const apiary = makeApiary<Bundle>({
      endpoints: { getBroken: entryOf(broken) },
    });
    expect(await rejection(apiary.respond("getBroken", {}, anonymous))).toEqual(
      new Error("boom"),
    );
    expect(
      await rejection(apiary.respond("nope", {}, anonymous)),
    ).toBeInstanceOf(UnknownEndpointError);
  });
});
