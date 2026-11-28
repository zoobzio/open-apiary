import type { H3Event } from "h3";

import { createApp, createRouter, defineEventHandler, toWebHandler } from "h3";
import { afterAll, describe, expect, it, vi } from "vitest";

import bundle, { FOUND, MISSING, TIME, state } from "./fixtures/bundle";

import { page } from "../src/docs";
import {
  callerOf,
  defineApiaryHandler,
  normalize,
  pathOf,
} from "../src/handler";

/**
 * The server: a middleware that reads the caller from the request, and the
 * handler of the bundle mounted with a prefix. The tests send `Request`
 * objects through the web handler.
 */
const handler = defineApiaryHandler(bundle, { base: "/api" });

const app = createApp();
app.use(
  defineEventHandler((event) => {
    const scopes = event.headers.get("x-scopes");
    const subject = event.headers.get("x-subject");
    if (scopes !== null) {
      event.context.apiary = {
        caller: {
          scopes: scopes === "" ? [] : scopes.split(","),
          ...(subject !== null && { subject }),
        },
      };
    }
  }),
);
app.use("/api", handler);

/** Makes a sender over an app. */
const sender = (target: ReturnType<typeof createApp>) => {
  const handle = toWebHandler(target);
  return (
    path: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
  ): Promise<Response> => handle(new Request(`http://localhost${path}`, init));
};

const send = sender(app);

/** Sends a JSON body. */
const json = (
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> =>
  send(path, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });

afterAll(() => handler.api.stop());

describe("normalize", () => {
  it("keeps one leading slash and no trailing slash", () => {
    expect(normalize("api/")).toBe("/api");
    expect(normalize(" //api/v1// ")).toBe("/api/v1");
  });

  it("answers the empty string for the root", () => {
    expect(normalize("/")).toBe("");
    expect(normalize("")).toBe("");
  });
});

describe("pathOf and callerOf", () => {
  /** An event with a path and nothing else. */
  const event = (path: string): H3Event =>
    ({
      path,
      headers: new Headers(),
      node: { req: { url: path, headers: { host: "localhost" }, socket: {} } },
      context: {},
    }) as unknown as H3Event;

  it("remove the base from the path", () => {
    expect(pathOf(event("/api/users/1?q=1"), "/api")).toBe("/users/1");
    expect(pathOf(event("/api"), "/api")).toBe("/");
    expect(pathOf(event("/users"), "")).toBe("/users");
    expect(pathOf(event("/"), "")).toBe("/");
  });

  it("leave a path that only starts with the letters of the base", () => {
    expect(pathOf(event("/apiary/users"), "/api")).toBe("/apiary/users");
  });

  it("fall back to the anonymous caller", () => {
    const bare = { context: {} } as H3Event;
    const empty = { context: { apiary: {} } } as unknown as H3Event;
    expect(callerOf(bare)).toEqual({ scopes: [] });
    expect(callerOf(empty)).toEqual({ scopes: [] });
  });
});

describe("the service of the handler", () => {
  it("is made over the bundle and not started before a call", async () => {
    expect(handler.api.openapi).toBe(bundle.openapi);
    expect(handler.api.registry.list().map((entry) => entry.id)).toEqual([
      "getHealth",
      "getUsersById",
      "getUsersMe",
      "postUsers",
    ]);
    expect(state.live).toBe(0);
  });

  it("serves the document and the page without a start", async () => {
    const document = await send("/api/openapi.json");
    expect(document.status).toBe(200);
    expect(document.headers.get("content-type")).toContain("application/json");
    expect(await document.json()).toEqual(bundle.openapi);

    const docs = await send("/api/docs");
    expect(docs.status).toBe(200);
    expect(docs.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await docs.text();
    expect(html).toBe(page("/api/openapi.json"));
    expect(html).toContain('url: "/api/openapi.json"');
    expect(html).toContain("Scalar.createApiReference");
    expect(state.live).toBe(0);
  });

  it("starts once, at the first calls", async () => {
    const all = await Promise.all([send("/api/health"), send("/api/health")]);
    expect(all.map((res) => res.status)).toEqual([200, 200]);
    expect(state.live).toBe(1);
  });
});

describe("the docs page", () => {
  it("escapes the url", () => {
    expect(page('/a"b/openapi.json')).toContain('url: "/a\\"b/openapi.json"');
  });
});

describe("a call", () => {
  it("runs an endpoint with no scopes for an anonymous request", async () => {
    const res = await send("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, time: TIME });
  });

  it("prefers the static route over the parameter", async () => {
    const res = await send("/api/users/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "me", name: "" });
  });

  it("gives the handler the caller of the middleware", async () => {
    const res = await send("/api/users/me", {
      headers: { "x-scopes": "", "x-subject": "ada" },
    });
    expect(await res.json()).toEqual({ id: "me", name: "ada" });
  });

  it("answers 403 with the scopes when the caller lacks them", async () => {
    const res = await send(`/api/users/${FOUND}`);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "forbidden",
      scopes: ["users:read"],
    });
  });

  it("runs the endpoint when the caller has the scopes", async () => {
    const res = await send(`/api/users/${FOUND}`, {
      headers: { "x-scopes": "users:read" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: FOUND, name: "Ada" });
  });

  it("sends the status and the body of an ApiaryError", async () => {
    const res = await send(`/api/users/${MISSING}`, {
      headers: { "x-scopes": "users:read" },
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("answers 400 for a path parameter that fails its validator", async () => {
    const res = await send("/api/users/not-a-uuid", {
      headers: { "x-scopes": "users:read" },
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalid_input");
    expect(body.issues).toEqual([
      expect.objectContaining({ part: "path", path: ["id"] }),
    ]);
  });

  it("reads the body of a POST and answers with the status of the endpoint", async () => {
    const res = await json("POST", "/api/users", { name: "Grace" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: FOUND, name: "Grace" });
  });

  it("answers 400 for a body that fails its validator", async () => {
    const res = await json("POST", "/api/users", { name: "" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_input");
  });

  it("answers 400 for a POST with no body", async () => {
    const res = await send("/api/users", { method: "POST" });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalid_input");
    expect(body.issues[0].part).toBe("body");
  });

  it("answers 404 for a path that no route matches", async () => {
    const res = await send("/api/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({
      statusCode: 404,
      statusMessage: "Not Found",
    });
  });

  it("answers 404 for a method that no route has", async () => {
    const res = await send("/api/health", { method: "DELETE" });
    expect(res.status).toBe(404);
  });
});

describe("the options", () => {
  /** Mounts a handler alone and returns it with a sender. */
  const mount = (
    options: Parameters<typeof defineApiaryHandler>[1],
    prefix?: string,
  ) => {
    const made = defineApiaryHandler(bundle, options);
    const target = createApp();
    if (prefix === undefined) {
      target.use(made);
    } else {
      target.use(prefix, made);
    }
    return { made, send: sender(target) };
  };

  it("mount at the root with no base", async () => {
    const { made, send } = mount({});
    expect((await send("/health")).status).toBe(200);
    expect((await send("/openapi.json")).status).toBe(200);
    expect(await (await send("/docs")).text()).toBe(page("/openapi.json"));
    await made.api.stop();
  });

  it("match the whole path when a router routes to the handler", async () => {
    const made = defineApiaryHandler(bundle, { base: "/v1" });
    const target = createApp();
    target.use(createRouter().use("/v1/**", made));
    const send = sender(target);
    expect((await send("/v1/health")).status).toBe(200);
    expect((await send("/v1/users/me")).status).toBe(200);
    expect((await send("/v1/openapi.json")).status).toBe(200);
    await made.api.stop();
  });

  it("build the caller with `caller`", async () => {
    const { made, send } = mount({
      caller: async (event) => ({
        scopes: ["users:read"],
        subject: event.headers.get("x-subject") ?? "",
      }),
    });
    expect((await send(`/users/${FOUND}`)).status).toBe(200);
    const me = await send("/users/me", { headers: { "x-subject": "ada" } });
    expect(await me.json()).toEqual({ id: "me", name: "ada" });
    await made.api.stop();
  });

  it("decide the scopes with `authorize`", async () => {
    const { made, send } = mount({ authorize: () => true });
    expect((await send(`/users/${FOUND}`)).status).toBe(200);
    await made.api.stop();
  });

  it("move the document and the page", async () => {
    const { made, send } = mount(
      { base: "/api", openapi: "spec.json", docs: "/reference/" },
      "/api",
    );
    expect((await send("/api/spec.json")).status).toBe(200);
    expect(await (await send("/api/reference")).text()).toBe(
      page("/api/spec.json"),
    );
    expect((await send("/api/openapi.json")).status).toBe(404);
    expect((await send("/api/docs")).status).toBe(404);
    await made.api.stop();
  });

  it("serve no page with `docs: false`, and neither with `openapi: false`", async () => {
    const page = mount({ docs: false });
    expect((await page.send("/docs")).status).toBe(404);
    expect((await page.send("/openapi.json")).status).toBe(200);

    const none = mount({ openapi: false });
    expect((await none.send("/docs")).status).toBe(404);
    expect((await none.send("/openapi.json")).status).toBe(404);
  });
});

describe("the start", () => {
  it("runs again at the next call when it failed", async () => {
    const made = defineApiaryHandler(bundle);
    const start = vi
      .spyOn(made.api, "start")
      .mockRejectedValueOnce(new Error("no database"));
    const target = createApp();
    target.use(made);
    const send = sender(target);

    // h3 logs an error that is not an H3Error as unhandled.
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await send("/health")).status).toBe(500);
    } finally {
      log.mockRestore();
    }
    expect((await send("/health")).status).toBe(200);
    expect(start).toHaveBeenCalledTimes(2);
    await made.api.stop();
  });
});
