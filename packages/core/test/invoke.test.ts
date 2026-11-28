import { ApiaryError, apiary } from "@open-apiary/schema";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import {
  ForbiddenError,
  InvalidInputError,
  InvalidOutputError,
  UnhandledEndpointError,
} from "../src/error";
import { invoke, parseInput } from "../src/invoke";
import {
  User,
  anonymous,
  caller,
  createUser,
  getUser,
  whoami,
} from "./fixture";

/** Returns the error that a promise rejects with. */
const rejection = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
};

describe("invoke", () => {
  it("answers with the status and the validated body", async () => {
    const result = await invoke(getUser, { path: { id: "42" } }, caller);
    expect(result).toEqual({
      status: 200,
      body: { id: "42", name: "user-42" },
    });
  });

  it("types the body from the output validator", async () => {
    const result = await invoke(getUser, { path: { id: "42" } }, caller);
    expectTypeOf(result.body).toEqualTypeOf<z.output<typeof User>>();
  });

  it("answers with the status that withStatus set", async () => {
    const result = await invoke(
      createUser,
      { body: { name: "Ada" } },
      { scopes: ["users:read", "users:write"] },
    );
    expect(result.status).toBe(202);
  });

  it("hands the handler the parsed parts, with defaults and coercion", async () => {
    const result = await invoke(
      createUser,
      {
        body: { name: "Ada" },
        query: { limit: "5" },
        headers: { "x-trace": "t1" },
      },
      { scopes: ["users:read", "users:write"] },
    );
    expect(result.body.id).toBe("new-5-t1");
  });

  it("counts a missing query and headers as empty objects", async () => {
    const result = await invoke(
      createUser,
      { body: { name: "Ada" } },
      { scopes: ["users:read", "users:write"] },
    );
    expect(result.body.id).toBe("new-10-none");
  });

  it("hands the handler the caller and the endpoint", async () => {
    const result = await invoke(whoami, {}, { scopes: ["a"], sub: "u1" });
    expect(result.body).toEqual({
      scopes: ["a"],
      id: "getWhoami",
      route: "/whoami",
    });
  });

  it("reports the operationId of the spec as the id", async () => {
    const named = whoami.withSpec({ operationId: "me" });
    const result = await invoke(named, {}, anonymous);
    expect(result.body.id).toBe("me");
  });

  it("strips what the output validator does not declare", async () => {
    const leaky = apiary
      .GET("/leaky", {}, User)
      .handle(() => ({ id: "1", name: "Ada", secret: "x" }) as never);
    const result = await invoke(leaky, {}, anonymous);
    expect(result.body).toEqual({ id: "1", name: "Ada" });
  });

  it("awaits an async handler", async () => {
    const slow = apiary
      .GET("/slow", {}, User)
      .handle(async () => ({ id: "1", name: "Ada" }));
    await expect(invoke(slow, {}, anonymous)).resolves.toEqual({
      status: 200,
      body: { id: "1", name: "Ada" },
    });
  });

  it("keeps no state between calls or endpoints", async () => {
    const first = await invoke(getUser, { path: { id: "1" } }, caller);
    const second = await invoke(getUser, { path: { id: "2" } }, caller);
    expect(first.body.id).toBe("1");
    expect(second.body.id).toBe("2");
  });
});

describe("invoke scopes", () => {
  it("refuses a caller without the scope, with a 403", async () => {
    const error = await rejection(
      invoke(getUser, { path: { id: "42" } }, anonymous),
    );
    expect(error).toBeInstanceOf(ForbiddenError);
    expect((error as ForbiddenError).status).toBe(403);
    expect((error as ForbiddenError).scopes).toEqual(["users:read"]);
    expect((error as ForbiddenError).body).toEqual({
      error: "forbidden",
      scopes: ["users:read"],
    });
  });

  it("requires every scope of the endpoint", async () => {
    await expect(
      invoke(createUser, { body: { name: "Ada" } }, caller),
    ).rejects.toThrow(ForbiddenError);
  });

  it("checks the scopes before it parses the input", async () => {
    await expect(invoke(getUser, { path: {} }, anonymous)).rejects.toThrow(
      ForbiddenError,
    );
  });

  it("does not run the handler for a refused caller", async () => {
    const handler = vi.fn(() => ({ id: "1", name: "Ada" }));
    const guarded = apiary
      .GET("/guarded", {}, User)
      .handle(handler)
      .withScopes("x");
    await expect(invoke(guarded, {}, anonymous)).rejects.toThrow(
      ForbiddenError,
    );
    expect(handler).not.toHaveBeenCalled();
  });

  it("asks the authorize function of the options", async () => {
    const authorize = vi.fn(() => true);
    const result = await invoke(getUser, { path: { id: "42" } }, anonymous, {
      authorize,
    });
    expect(result.status).toBe(200);
    expect(authorize).toHaveBeenCalledWith(anonymous, ["users:read"]);
  });

  it("refuses when the authorize function says no", async () => {
    await expect(
      invoke(getUser, { path: { id: "42" } }, caller, {
        authorize: () => false,
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("does not ask the authorize function for an endpoint with no scopes", async () => {
    const authorize = vi.fn(() => false);
    await invoke(whoami, {}, anonymous, { authorize });
    expect(authorize).not.toHaveBeenCalled();
  });
});

describe("invoke failures", () => {
  it("rejects an invalid input with a 400 and the issues", async () => {
    const error = await rejection(invoke(getUser, { path: {} }, caller));
    expect(error).toBeInstanceOf(InvalidInputError);
    const invalid = error as InvalidInputError;
    expect(invalid.status).toBe(400);
    expect(invalid.issues).toHaveLength(1);
    expect(invalid.issues[0]).toMatchObject({ part: "path", path: ["id"] });
    expect(invalid.body).toMatchObject({ error: "invalid_input" });
  });

  it("lists the issues of every part", async () => {
    const error = await rejection(
      invoke(
        createUser,
        { body: {}, query: { limit: "x" } },
        { scopes: ["users:read", "users:write"] },
      ),
    );
    const parts = (error as InvalidInputError).issues.map((i) => i.part);
    expect(parts.sort()).toEqual(["body", "query"]);
  });

  it("rejects an invalid output with a 500 that hides the issues", async () => {
    const broken = apiary
      .GET("/broken", {}, User)
      .handle(() => ({ id: 1 }) as never);
    const error = await rejection(invoke(broken, {}, anonymous));
    expect(error).toBeInstanceOf(InvalidOutputError);
    const invalid = error as InvalidOutputError;
    expect(invalid.status).toBe(500);
    expect(invalid.body).toEqual({ error: "invalid_output" });
    expect(invalid.issues.every((issue) => issue.part === "output")).toBe(true);
  });

  it("rejects an endpoint with no handler", async () => {
    const bare = apiary.GET("/bare", {}, User);
    const error = await rejection(invoke(bare, {}, anonymous));
    expect(error).toBeInstanceOf(UnhandledEndpointError);
    expect((error as UnhandledEndpointError).id).toBe("getBare");
  });

  it("lets an ApiaryError of the handler through as it is", async () => {
    const error = await rejection(
      invoke(getUser, { path: { id: "missing" } }, caller),
    );
    expect(error).toBeInstanceOf(ApiaryError);
    expect((error as ApiaryError).status).toBe(404);
    expect((error as ApiaryError).body).toEqual({ code: "not_found" });
  });

  it("lets any other error of the handler through as it is", async () => {
    const boom = new Error("boom");
    const failing = apiary.GET("/failing", {}, User).handle(() => {
      throw boom;
    });
    expect(await rejection(invoke(failing, {}, anonymous))).toBe(boom);
  });
});

describe("parseInput", () => {
  it("leaves out a part with no validator", () => {
    const input = parseInput(
      { path: z.object({ id: z.string() }) },
      { path: { id: "1" }, query: { a: "1" }, body: { b: 2 } },
    );
    expect(input).toEqual({ path: { id: "1" } });
  });

  it("hands a missing body to its validator as undefined", () => {
    const input = parseInput({ body: z.string().optional() }, {});
    expect(input).toEqual({ body: undefined });
    expect(() => parseInput({ body: z.string() }, {})).toThrow(
      InvalidInputError,
    );
  });
});
