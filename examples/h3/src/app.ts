import type { App } from "h3";

import bundle from "@open-apiary/example-api";
import document from "@open-apiary/example-api/openapi.json" with { type: "json" };
import { createApiaryRouter } from "@open-apiary/h3";
import { createApp, createError, defineEventHandler } from "h3";

import { callerOf } from "./auth.ts";

/** The path that the API mounts at. The `servers` of the document name it. */
export const BASE = "/api";

/**
 * Makes the app. The API package is the whole of the API: this file only
 * hosts it. The router has one route for each endpoint of the bundle, and a
 * route imports the module of its endpoint at its first request. With the
 * document, it also serves `/api/openapi.json` and `/api/docs`.
 */
export const makeApp = (): App => {
  const app = createApp();

  app.use(
    createApiaryRouter(bundle, { base: BASE, document, caller: callerOf }),
  );

  // The router passes on what no route takes. This handler answers it.
  app.use(
    defineEventHandler(() => {
      throw createError({ statusCode: 404, statusMessage: "Not Found" });
    }),
  );

  return app;
};
