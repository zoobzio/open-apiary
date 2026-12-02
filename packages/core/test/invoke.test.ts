import {
  ApiaryException,
  ForbiddenException,
  InvalidInputException,
  UnauthorizedException,
  UnsupportedMediaTypeException,
  apiary,
} from "@open-apiary/schema";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import { InvalidOutputError, UnhandledEndpointError } from "../src/error";
import { formOf, invoke, parseInput, pointerOf } from "../src/invoke";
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

describe("invoke callers", () => {
  const me = apiary
    .GET("/me", {}, z.string())
    .withAuth()
    .handle((ctx) => {
      expectTypeOf(ctx.caller.scopes).toEqualTypeOf<readonly string[]>();
      return String(ctx.caller.subject);
    });

  it("refuses a request with no caller on an endpoint that requires one, with a 401", async () => {
    const error = await rejection(invoke(me, {}, undefined));
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).status).toBe(401);
    expect((error as UnauthorizedException).detail).toBe(
      "the request has no caller",
    );
  });

  it("runs the handler for a caller with no scopes", async () => {
    await expect(
      invoke(me, {}, { scopes: [], subject: "ada" }),
    ).resolves.toEqual({ status: 200, body: "ada" });
  });

  it("refuses a request with no caller on an endpoint with scopes, with a 401", async () => {
    const authorize = vi.fn(() => true);
    await expect(
      invoke(getUser, { path: { id: "42" } }, undefined, { authorize }),
    ).rejects.toThrow(UnauthorizedException);
    // The function decides for a caller, and a request with none has none.
    expect(authorize).not.toHaveBeenCalled();
  });

  it("checks the caller before it parses the input", async () => {
    await expect(invoke(getUser, { path: {} }, undefined)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it("runs an endpoint that requires no caller with none", async () => {
    const result = await invoke(whoami, {}, undefined);
    expect(result.body.scopes).toEqual([]);
  });
});

describe("invoke scopes", () => {
  it("refuses a caller without the scope, with a 403", async () => {
    const error = await rejection(
      invoke(getUser, { path: { id: "42" } }, anonymous),
    );
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).status).toBe(403);
    expect((error as ForbiddenException).code).toBe("forbidden");
    expect((error as ForbiddenException).extensions).toEqual({
      scopes: ["users:read"],
    });
    expect((error as ForbiddenException).detail).toBe(
      "the caller lacks a scope of: users:read",
    );
  });

  it("requires every scope of the endpoint", async () => {
    await expect(
      invoke(createUser, { body: { name: "Ada" } }, caller),
    ).rejects.toThrow(ForbiddenException);
  });

  it("checks the scopes before it parses the input", async () => {
    await expect(invoke(getUser, { path: {} }, anonymous)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("does not run the handler for a refused caller", async () => {
    const handler = vi.fn(() => ({ id: "1", name: "Ada" }));
    const guarded = apiary
      .GET("/guarded", {}, User)
      .handle(handler)
      .withScopes("x");
    await expect(invoke(guarded, {}, anonymous)).rejects.toThrow(
      ForbiddenException,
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
    ).rejects.toThrow(ForbiddenException);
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
    expect(error).toBeInstanceOf(InvalidInputException);
    const invalid = error as InvalidInputException;
    expect(invalid.status).toBe(400);
    expect(invalid.code).toBe("invalid_input");
    expect(invalid.extensions.errors).toEqual([
      { in: "path", pointer: "#/id", detail: expect.any(String) },
    ]);
    expect(invalid.message).toContain("path #/id: ");
  });

  it("lists the issues of every part", async () => {
    const error = await rejection(
      invoke(
        createUser,
        { body: {}, query: { limit: "x" } },
        { scopes: ["users:read", "users:write"] },
      ),
    );
    const errors = (error as InvalidInputException).extensions.errors as {
      in: string;
      pointer: string;
    }[];
    expect(
      errors.map((issue) => `${issue.in} ${issue.pointer}`).sort(),
    ).toEqual(["body #/name", "query #/limit"]);
  });

  it("names the headers part as OpenAPI does", async () => {
    const strict = apiary
      .GET("/strict", { headers: z.object({ "x-trace": z.string() }) }, User)
      .handle(() => ({ id: "1", name: "Ada" }));
    const error = await rejection(invoke(strict, {}, anonymous));
    expect((error as InvalidInputException).extensions.errors).toEqual([
      { in: "header", pointer: "#/x-trace", detail: expect.any(String) },
    ]);
  });

  it("rejects an invalid output with an error that is no ApiaryException", async () => {
    const broken = apiary
      .GET("/broken", {}, User)
      .handle(() => ({ id: 1 }) as never);
    const error = await rejection(invoke(broken, {}, anonymous));
    expect(error).toBeInstanceOf(InvalidOutputError);
    const invalid = error as InvalidOutputError;
    expect(invalid).not.toBeInstanceOf(ApiaryException);
    expect(invalid.issues).toEqual([
      { pointer: "#/id", detail: expect.any(String) },
      { pointer: "#/name", detail: expect.any(String) },
    ]);
    expect(invalid.message).toContain("#/id: ");
  });

  it("rejects an endpoint with no handler", async () => {
    const bare = apiary.GET("/bare", {}, User);
    const error = await rejection(invoke(bare, {}, anonymous));
    expect(error).toBeInstanceOf(UnhandledEndpointError);
    expect((error as UnhandledEndpointError).id).toBe("getBare");
  });

  it("lets an ApiaryException of the handler through as it is", async () => {
    const error = await rejection(
      invoke(getUser, { path: { id: "missing" } }, caller),
    );
    expect(error).toBeInstanceOf(ApiaryException);
    expect((error as ApiaryException).status).toBe(404);
    expect((error as ApiaryException).code).toBe("user_not_found");
    expect((error as ApiaryException).extensions).toEqual({ id: "missing" });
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
      InvalidInputException,
    );
  });
});

describe("pointerOf", () => {
  it("makes the JSON Pointer of a path, as a URI fragment", () => {
    expect(pointerOf([])).toBe("#");
    expect(pointerOf(["address", "zip"])).toBe("#/address/zip");
    expect(pointerOf(["items", 0, "id"])).toBe("#/items/0/id");
  });

  it("escapes a key, as RFC 6901 says", () => {
    expect(pointerOf(["a/b", "c~d", "e f"])).toBe("#/a~1b/c~0d/e%20f");
  });
});

describe("a form", () => {
  const Upload = z.object({
    title: z.string(),
    size: z.coerce.number().optional(),
    tags: z.array(z.string()).default([]),
    files: z.array(z.file()).optional(),
  });
  const upload = apiary
    .POST(
      "/uploads",
      { form: Upload },
      z.object({ names: z.array(z.string()) }),
    )
    .handle((_ctx, input) => ({
      names: [
        input.form.title,
        ...input.form.tags,
        ...(input.form.files ?? []).map((file) => file.name),
      ],
    }));

  /** Returns what a function throws. */
  const thrownBy = (run: () => unknown): unknown => {
    try {
      run();
    } catch (error) {
      return error;
    }
    throw new Error("expected a throw");
  };

  it("parses a FormData, with its files", async () => {
    const form = new FormData();
    form.set("title", "report");
    form.append("tags", "a");
    form.append("tags", "b");
    form.append("files", new File(["x"], "x.txt"));
    const result = await invoke(upload, { form }, anonymous);
    expect(result.body).toEqual({ names: ["report", "a", "b", "x.txt"] });
  });

  it("parses an object of fields", () => {
    expect(
      parseInput({ form: Upload }, { form: { title: "t", size: "3" } }),
    ).toEqual({ form: { title: "t", size: 3, tags: [] } });
  });

  it("makes a list of the one value of a field that takes a list", () => {
    const form = new FormData();
    form.set("title", "t");
    form.set("tags", "a");
    expect(formOf(Upload, form)).toEqual({ title: "t", tags: ["a"] });
    expect(formOf(Upload, { title: "t", tags: "a" })).toEqual({
      title: "t",
      tags: ["a"],
    });
  });

  it("keeps a field that repeats as a list, for the validator to refuse", () => {
    const form = new FormData();
    form.append("title", "a");
    form.append("title", "b");
    const error = thrownBy(() => parseInput({ form: Upload }, { form }));
    expect(error).toBeInstanceOf(InvalidInputException);
    expect((error as InvalidInputException).extensions.errors).toMatchObject([
      { in: "form", pointer: "#/title" },
    ]);
  });

  it("refuses an input with no form with a 415", async () => {
    const error = await rejection(
      invoke(upload, { body: { title: "t" } }, anonymous),
    );
    expect(error).toBeInstanceOf(UnsupportedMediaTypeException);
    expect((error as UnsupportedMediaTypeException).status).toBe(415);
  });
});
