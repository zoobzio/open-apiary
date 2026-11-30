import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";

import type { BundleEntry } from "open-apiary";

import { apiary, invoke } from "open-apiary";

import { mockApiary, mockBundle, mockCaller } from "../src";

const health = apiary
  .GET("/health", {}, z.object({ ok: z.literal(true) }))
  .handle(() => ({ ok: true }))
  .withTags("system");

const getUser = apiary
  .GET("/users/{id}", { path: z.object({ id: z.string() }) }, z.string())
  .handle((_ctx, input) => input.path.id)
  .withScopes("users:read")
  .withStatus(203);

/** The data of a bundle entry: the entry less its loader. */
const data = ({ load: _load, ...rest }: BundleEntry) => rest;

describe("mockBundle", () => {
  it("makes one entry for each endpoint, with its data", () => {
    const bundle = mockBundle({ getHealth: health, getUsersById: getUser });
    const first = data(bundle.endpoints.getHealth);
    const second = data(bundle.endpoints.getUsersById);
    expect(first).toEqual({
      id: "getHealth",
      method: "GET",
      route: "/health",
      status: 200,
      scopes: [],
      tags: ["system"],
    });
    expect(second).toEqual({
      id: "getUsersById",
      method: "GET",
      route: "/users/{id}",
      status: 203,
      scopes: ["users:read"],
      tags: [],
    });
  });

  it("loads the endpoint as a route module", async () => {
    const bundle = mockBundle({ getHealth: health });
    const module = await bundle.endpoints.getHealth.load();
    expect(module.default).toBe(health);
  });

  it("types the loaded endpoint, so invoke types the body", async () => {
    const bundle = mockBundle({ getUsersById: getUser });
    const { default: endpoint } = await bundle.endpoints.getUsersById.load();
    const { body } = await invoke(
      endpoint,
      { path: { id: "7" } },
      mockCaller(["users:read"]),
    );
    expectTypeOf(body).toEqualTypeOf<string>();
    expect(body).toBe("7");
  });

  it("makes a bundle with no endpoints", () => {
    expect(mockBundle({})).toEqual({ endpoints: {} });
  });
});

describe("mockApiary", () => {
  it("makes a service over the endpoints, typed by them", async () => {
    const service = mockApiary({ getHealth: health, getUsersById: getUser });
    expect(service.endpoints.map((entry) => entry.id)).toEqual([
      "getHealth",
      "getUsersById",
    ]);
    const { status, body } = await service.invoke(
      "getUsersById",
      { path: { id: "7" } },
      mockCaller(["users:read"]),
    );
    expectTypeOf(body).toEqualTypeOf<string>();
    expect({ status, body }).toEqual({ status: 203, body: "7" });
  });

  it("passes the options on", async () => {
    const service = mockApiary(
      { getUsersById: getUser },
      { authorize: () => true, document: { openapi: "3.1.0" } },
    );
    expect(service.document).toEqual({ openapi: "3.1.0" });
    const answer = await service.respond(
      "getUsersById",
      { path: { id: "7" } },
      mockCaller(),
    );
    expect(answer.status).toBe(203);
  });
});

describe("mockCaller", () => {
  it("has no scopes by default", () => {
    expect(mockCaller()).toEqual({ scopes: [] });
  });

  it("keeps the scopes and the other members", () => {
    expect(mockCaller(["a"], { subject: "x" })).toEqual({
      scopes: ["a"],
      subject: "x",
    });
  });

  it("lets the scopes win over a scopes member of the rest", () => {
    expect(mockCaller(["a"], { scopes: ["b"] }).scopes).toEqual(["a"]);
  });
});
