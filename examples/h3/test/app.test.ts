import { toWebHandler } from "h3";
import { describe, expect, it } from "vitest";

import { makeApp } from "../src/app.ts";

const handle = toWebHandler(makeApp());

/** Sends a request to the app, with the bearer token when one is given. */
const send = (
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<Response> =>
  handle(
    new Request(`http://localhost${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.token !== undefined && {
          authorization: `Bearer ${init.token}`,
        }),
        ...(init.body !== undefined && { "content-type": "application/json" }),
      },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    }),
  );

describe("the h3 example", () => {
  let id: string;

  it("serves an endpoint with no scopes to anyone", async () => {
    const res = await send("/api/health");
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });

  it("serves the endpoint of the preset, with the clock that the preset ships", async () => {
    // The server registers no provider: the bundle of the API carries them.
    const res = await send("/api/time");
    expect(res.status).toBe(200);
    const { time } = await res.json();
    expect(Number.isNaN(Date.parse(time))).toBe(false);
    const health = await (await send("/api/health")).json();
    expect(Number.isNaN(Date.parse(health.time))).toBe(false);
  });

  it("answers 401, with a challenge, for a request with no token on an endpoint that requires a caller", async () => {
    for (const path of ["/api/users", "/api/me"]) {
      const res = await send(path);
      expect(res.status).toBe(401);
      expect(res.headers.get("content-type")).toBe("application/problem+json");
      expect(res.headers.get("www-authenticate")).toBe("Bearer");
      expect(await res.json()).toEqual({
        type: "about:blank",
        title: "Unauthorized",
        status: 401,
        detail: "the request has no caller",
        code: "unauthorized",
      });
    }
    const unknown = await send("/api/me", { token: "no-such-token" });
    expect(unknown.status).toBe(401);
  });

  it("says who calls on an endpoint that requires a caller and no scope", async () => {
    const res = await send("/api/me", { token: "auditor-token" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      subject: "auditor",
      scopes: ["audit:read"],
    });
  });

  it("refuses a caller without the scope of the endpoint", async () => {
    const res = await send("/api/users", { token: "auditor-token" });
    expect(res.status).toBe(403);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect(await res.json()).toEqual({
      type: "about:blank",
      title: "Forbidden",
      status: 403,
      detail: "the caller lacks a scope of: users:read",
      code: "forbidden",
      scopes: ["users:read"],
    });
  });

  it("refuses a create with the token of a reader", async () => {
    const res = await send("/api/users", {
      method: "POST",
      token: "reader-token",
      body: { name: "Ada", email: "ada@example.com" },
    });
    expect(res.status).toBe(403);
  });

  it("makes a user with the token of a writer", async () => {
    const res = await send("/api/users", {
      method: "POST",
      token: "writer-token",
      body: { name: "Ada", email: "ada@example.com" },
    });
    expect(res.status).toBe(201);
    const user = await res.json();
    expect(user).toMatchObject({ name: "Ada", email: "ada@example.com" });
    id = user.id;
  });

  it("rejects a body that fails the validator of the endpoint", async () => {
    const res = await send("/api/users", {
      method: "POST",
      token: "writer-token",
      body: { name: "Ada", email: "not-an-email" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("invalid_input");
  });

  it("finds the user through another route", async () => {
    const one = await send(`/api/users/${id}`, { token: "reader-token" });
    expect(one.status).toBe(200);
    expect((await one.json()).id).toBe(id);

    const all = await send("/api/users?limit=1", { token: "reader-token" });
    expect(await all.json()).toHaveLength(1);
  });

  it("removes the user, and then does not find it", async () => {
    const gone = await send(`/api/users/${id}`, {
      method: "DELETE",
      token: "writer-token",
    });
    expect(gone.status).toBe(204);
    const res = await send(`/api/users/${id}`, { token: "reader-token" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      detail: `no user with id ${id}`,
      code: "user_not_found",
      id,
    });
  });

  it("writes the notes of each request to the trail when the request ends", async () => {
    // The audit of a request is per lifetime, and the trail is a singleton: both
    // are providers of the API package, and the server registered neither.
    const res = await send("/api/audit", { token: "auditor-token" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      `writer: created ${id}`,
      `writer: removed ${id}`,
    ]);
    expect((await send("/api/audit", { token: "writer-token" })).status).toBe(
      403,
    );
  });

  it("serves the document and the docs page", async () => {
    const spec = await send("/api/openapi.json");
    expect((await spec.json()).info.title).toBe("Example API");
    const docs = await send("/api/docs");
    expect(docs.headers.get("content-type")).toContain("text/html");
    expect(await docs.text()).toContain('url: "/api/openapi.json"');
  });

  it("answers 404 for what no route takes", async () => {
    expect((await send("/api/nope")).status).toBe(404);
    expect((await send("/elsewhere")).status).toBe(404);
  });
});
