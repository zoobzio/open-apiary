import type { App, H3Event } from "h3";
import type { Apiary, ApiaryOptions } from "open-apiary";
import type { RouterOptions } from "../src/types";

import { createApp, createRouter, defineEventHandler, toWebHandler } from "h3";
import { mockApiary } from "@open-apiary/testing";
import {
  UnfilledContractsError,
  UnknownEndpointError,
  makeApiary,
} from "open-apiary";
import { describe, expect, it, vi } from "vitest";

import apiary, {
  DOCUMENT,
  FOUND,
  MISSING,
  bundle,
  endpoints,
} from "./fixtures/bundle";

import { page } from "../src/docs";
import {
  callerOf,
  defineApiaryRoute,
  normalize,
  toH3Route,
} from "../src/route";
import { createApiaryRouter } from "../src/router";

/** Makes a sender over an app. The tests send `Request` objects through the web handler. */
const sender = (target: App) => {
  const handle = toWebHandler(target);
  return (
    path: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
  ): Promise<Response> => handle(new Request(`http://localhost${path}`, init));
};

/** Mounts a router over an engine alone and returns a sender. */
const mount = (options: RouterOptions = {}, engine: Apiary = apiary) => {
  const target = createApp();
  target.use(createApiaryRouter(engine, options));
  return sender(target);
};

/** Makes an engine over the endpoints of the tests, with no document. */
const bare = (options: ApiaryOptions = {}): Apiary =>
  mockApiary(endpoints, options);

/**
 * The server: a middleware that reads the caller from the request, and the
 * router of the bundle under `/api`.
 */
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
app.use(createApiaryRouter(apiary, { base: "/api" }));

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

describe("toH3Route", () => {
  it("marks each parameter with a colon", () => {
    expect(toH3Route("/users/{id}")).toBe("/users/:id");
    expect(toH3Route("/teams/{team}/members/{member}")).toBe(
      "/teams/:team/members/:member",
    );
  });

  it("leaves a route with no parameter as it is", () => {
    expect(toH3Route("/users")).toBe("/users");
    expect(toH3Route("/")).toBe("/");
  });

  it("puts the normalized base in front", () => {
    expect(toH3Route("/users/{id}", "api/")).toBe("/api/users/:id");
    expect(toH3Route("/users", "/")).toBe("/users");
  });
});

describe("callerOf", () => {
  it("is undefined for a request that no middleware describes", () => {
    const bare = { context: {} } as H3Event;
    const empty = { context: { apiary: {} } } as unknown as H3Event;
    expect(callerOf(bare)).toBeUndefined();
    expect(callerOf(empty)).toBeUndefined();
  });

  it("is the caller that a middleware set", () => {
    const caller = { scopes: ["users:read"] };
    const event = { context: { apiary: { caller } } } as unknown as H3Event;
    expect(callerOf(event)).toBe(caller);
  });
});

describe("the docs page", () => {
  it("escapes the url", () => {
    expect(page('/a"b/openapi.json')).toContain('url: "/a\\"b/openapi.json"');
  });
});

describe("a route", () => {
  it("serves an endpoint on a router, under a route of its own", async () => {
    const target = createApp();
    target.use(
      createRouter().get(
        "/people/:id",
        defineApiaryRoute(
          mockApiary(endpoints, { authorize: () => true }),
          "getUsersById",
          { caller: () => ({ scopes: [] }) },
        ),
      ),
    );
    const res = await sender(target)(`/people/${FOUND}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: FOUND, name: "Ada" });
  });

  it("throws for an id that the engine lacks", () => {
    expect(() => defineApiaryRoute(bare(), "nope")).toThrow(
      UnknownEndpointError,
    );
  });

  it("does not load its endpoint before the first request, and loads it once", async () => {
    const load = vi.fn(() => Promise.resolve({ default: endpoints.getHealth }));
    const engine = makeApiary({
      endpoints: { getHealth: { ...bundle.endpoints.getHealth, load } },
    });
    const target = createApp();
    target.use(
      createRouter().get("/health", defineApiaryRoute(engine, "getHealth")),
    );
    const hit = sender(target);
    expect(load).not.toHaveBeenCalled();

    const all = await Promise.all([hit("/health"), hit("/health")]);
    expect(all.map((res) => res.status)).toEqual([200, 200]);
    await hit("/health");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("loads again at the next request when a load failed", async () => {
    const load = vi
      .fn(() => Promise.resolve({ default: endpoints.getHealth }))
      .mockRejectedValueOnce(new Error("no module"));
    const engine = makeApiary({
      endpoints: { getHealth: { ...bundle.endpoints.getHealth, load } },
    });
    const target = createApp();
    target.use(
      createRouter().get("/health", defineApiaryRoute(engine, "getHealth")),
    );
    const hit = sender(target);

    // The engine writes the error of the load with `console.error`.
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await hit("/health")).status).toBe(500);
    } finally {
      log.mockRestore();
    }
    expect((await hit("/health")).status).toBe(200);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("the router of an engine", () => {
  it("loads only the endpoint of the route that a request hits", async () => {
    const loads: string[] = [];
    const spied = {
      endpoints: Object.fromEntries(
        Object.entries(bundle.endpoints).map(([id, entry]) => [
          id,
          {
            ...entry,
            load: () => {
              loads.push(id);
              return entry.load();
            },
          },
        ]),
      ),
    };
    const hit = mount({}, makeApiary(spied, { document: DOCUMENT }));
    expect(loads).toEqual([]);

    await hit("/openapi.json");
    await hit("/docs");
    await hit("/nope");
    expect(loads).toEqual([]);

    await hit("/health");
    await hit("/health");
    expect(loads).toEqual(["getHealth"]);

    await hit("/users/me");
    expect(loads).toEqual(["getHealth", "getUsersMe"]);
  });

  it("serves the document and the page", async () => {
    const document = await send("/api/openapi.json");
    expect(document.status).toBe(200);
    expect(document.headers.get("content-type")).toContain("application/json");
    expect(await document.json()).toEqual(DOCUMENT);

    const docs = await send("/api/docs");
    expect(docs.status).toBe(200);
    expect(docs.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await docs.text();
    expect(html).toBe(page("/api/openapi.json"));
    expect(html).toContain("Scalar.createApiReference");
  });
});

describe("a call", () => {
  it("runs an endpoint with no scopes for an anonymous request", async () => {
    const res = await send("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("prefers the static route over the parameter", async () => {
    const res = await send("/api/users/me", { headers: { "x-scopes": "" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "me", name: "" });
  });

  it("answers 401 for a request with no caller, when the endpoint requires one", async () => {
    for (const path of ["/api/users/me", `/api/users/${FOUND}`]) {
      const res = await send(path);
      expect(res.status).toBe(401);
      expect(res.headers.get("content-type")).toBe("application/problem+json");
      expect(res.headers.get("www-authenticate")).toBeNull();
      expect(await res.json()).toEqual({
        type: "about:blank",
        title: "Unauthorized",
        status: 401,
        detail: "the request has no caller",
        code: "unauthorized",
      });
    }
  });

  it("sends the challenge of the engine with a 401", async () => {
    const target = createApp();
    target.use(
      createApiaryRouter(mockApiary(endpoints, { challenge: "Bearer" })),
    );
    const res = await sender(target)("/users/me");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe("Bearer");
  });

  it("gives the handler the caller of the middleware", async () => {
    const res = await send("/api/users/me", {
      headers: { "x-scopes": "", "x-subject": "ada" },
    });
    expect(await res.json()).toEqual({ id: "me", name: "ada" });
  });

  it("answers 403 with the scopes when the caller lacks them", async () => {
    const res = await send(`/api/users/${FOUND}`, {
      headers: { "x-scopes": "" },
    });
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

  it("runs the endpoint when the caller has the scopes", async () => {
    const res = await send(`/api/users/${FOUND}`, {
      headers: { "x-scopes": "users:read" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: FOUND, name: "Ada" });
  });

  it("sends the problem of an exception that the endpoint declares", async () => {
    const res = await send(`/api/users/${MISSING}`, {
      headers: { "x-scopes": "users:read" },
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect(await res.json()).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      detail: "no such user",
      code: "not_found",
    });
  });

  it("answers 400 for a path parameter that fails its validator", async () => {
    const res = await send("/api/users/not-a-uuid", {
      headers: { "x-scopes": "users:read" },
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("invalid_input");
    expect(body.errors).toEqual([
      { in: "path", pointer: "#/id", detail: expect.any(String) },
    ]);
  });

  it("decodes a path parameter", async () => {
    const res = await send("/api/tags/caf%C3%A9%20au%20lait");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "café au lait" });
  });

  it("reads the query and the headers", async () => {
    const res = await send("/api/search?limit=5", {
      headers: { "x-trace": "t1" },
    });
    expect(await res.json()).toEqual({ limit: 5, trace: "t1" });
    expect((await send("/api/search?limit=500")).status).toBe(400);
  });

  it("reads the body of a POST and answers with the status of the endpoint", async () => {
    const res = await json("POST", "/api/users", { name: "Grace" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: FOUND, name: "Grace" });
  });

  it("answers 400 for a body that fails its validator", async () => {
    const res = await json("POST", "/api/users", { name: "" });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("invalid_input");
  });

  it("answers 400 for a POST with no body", async () => {
    const res = await send("/api/users", { method: "POST" });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("invalid_input");
    expect(body.errors[0].in).toBe("body");
  });

  it("reads a multipart form, with its file", async () => {
    const form = new FormData();
    form.set("name", "ada");
    form.set("tags", "one");
    form.set("image", new File(["pixels"], "ada.png", { type: "image/png" }));
    const res = await send("/api/avatars", { method: "POST", body: form });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      name: "ada",
      tags: ["one"],
      image: "ada.png",
      size: 6,
    });
  });

  it("reads a urlencoded form", async () => {
    const res = await send("/api/avatars", {
      method: "POST",
      body: new URLSearchParams([
        ["name", "ada"],
        ["tags", "one"],
        ["tags", "two"],
      ]),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      name: "ada",
      tags: ["one", "two"],
      image: null,
      size: 0,
    });
  });

  it("answers 400 for a form that fails its validator", async () => {
    const res = await send("/api/avatars", {
      method: "POST",
      body: new URLSearchParams({ name: "" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).errors).toMatchObject([
      { in: "form", pointer: "#/name" },
    ]);
  });

  it("answers 400 for a multipart body that does not parse", async () => {
    const res = await send("/api/avatars", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x" },
      body: "nonsense",
    });
    expect(res.status).toBe(400);
  });

  it("answers 415 for a JSON body to an endpoint that takes a form", async () => {
    const res = await json("POST", "/api/avatars", { name: "ada" });
    expect(res.status).toBe(415);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect((await res.json()).code).toBe("unsupported_media_type");
  });

  it("still reads a urlencoded body for an endpoint with a body", async () => {
    const res = await send("/api/users", {
      method: "POST",
      body: new URLSearchParams({ name: "Grace" }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: FOUND, name: "Grace" });
  });

  it("answers a 204 with no body", async () => {
    const res = await send(`/api/users/${FOUND}`, { method: "DELETE" });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
  });

  it("answers 404 for a path that no route matches", async () => {
    const res = await send("/api/nope");
    expect(res.status).toBe(404);
  });

  it("passes on a method that the route does not have", async () => {
    const res = await send("/api/health", { method: "DELETE" });
    expect(res.status).toBe(404);
  });

  it("lets a later handler of the app take what no route takes", async () => {
    const target = createApp();
    target.use(createApiaryRouter(apiary));
    target.use(defineEventHandler(() => "fallback"));
    expect(await (await sender(target)("/nope")).text()).toBe("fallback");
  });

  it("answers a 500 that says nothing of an error that the endpoint does not declare", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      for (const path of ["/api/broken", "/api/undeclared"]) {
        const res = await send(path);
        expect(res.status).toBe(500);
        expect(res.headers.get("content-type")).toBe(
          "application/problem+json",
        );
        expect(await res.json()).toEqual({
          type: "about:blank",
          title: "Internal Server Error",
          status: 500,
          code: "internal_error",
        });
      }
      // The engine reports each one: h3 sees no error.
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
    }
  });

  it("sends a success as JSON", async () => {
    const res = await send("/api/health");
    expect(res.headers.get("content-type")).toContain("application/json");
  });
});

describe("the options", () => {
  it("mount at the root with no base", async () => {
    const hit = mount();
    expect((await hit("/health")).status).toBe(200);
    expect((await hit("/openapi.json")).status).toBe(200);
    expect(await (await hit("/docs")).text()).toBe(page("/openapi.json"));
  });

  it("serve nothing outside the base", async () => {
    const hit = mount({ base: "/v1" });
    expect((await hit("/v1/health")).status).toBe(200);
    expect((await hit("/health")).status).toBe(404);
  });

  it("build the caller with `caller`", async () => {
    const hit = mount({
      caller: async (event) => ({
        scopes: ["users:read"],
        subject: event.headers.get("x-subject") ?? "",
      }),
    });
    expect((await hit(`/users/${FOUND}`)).status).toBe(200);
    const me = await hit("/users/me", { headers: { "x-subject": "ada" } });
    expect(await me.json()).toEqual({ id: "me", name: "ada" });
  });

  it("leave the scopes to the `authorize` of the engine", async () => {
    const hit = mount(
      { caller: () => ({ scopes: [] }) },
      bare({ authorize: () => true }),
    );
    expect((await hit(`/users/${FOUND}`)).status).toBe(200);
  });

  it("serve no document and no page for an engine without one", async () => {
    const hit = mount({}, bare());
    expect((await hit("/openapi.json")).status).toBe(404);
    expect((await hit("/docs")).status).toBe(404);
  });

  it("move the document and the page", async () => {
    const hit = mount({
      base: "/api",
      openapi: "spec.json",
      docs: "/reference/",
    });
    expect((await hit("/api/spec.json")).status).toBe(200);
    expect(await (await hit("/api/reference")).text()).toBe(
      page("/api/spec.json"),
    );
    expect((await hit("/api/openapi.json")).status).toBe(404);
    expect((await hit("/api/docs")).status).toBe(404);
  });

  it("serve no page with `docs: false`, and neither with `openapi: false`", async () => {
    const noPage = mount({ docs: false });
    expect((await noPage("/docs")).status).toBe(404);
    expect((await noPage("/openapi.json")).status).toBe(200);

    const none = mount({ openapi: false });
    expect((await none("/docs")).status).toBe(404);
    expect((await none("/openapi.json")).status).toBe(404);
  });
});

describe("the contracts of the engine", () => {
  it("fails to mount an engine with a contract that no class fills", () => {
    const open = makeApiary({ ...bundle, contracts: ["mailer", "users"] });
    expect(() => createApiaryRouter(open)).toThrow(UnfilledContractsError);
    expect(() => createApiaryRouter(open)).toThrow(/"mailer", "users"/);
  });
});
