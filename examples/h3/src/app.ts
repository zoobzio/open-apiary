import type { App } from "h3";

import bundle from "@open-apiary/example-api";
import document from "@open-apiary/example-api/openapi.json" with { type: "json" };
import { createApiaryRouter } from "@open-apiary/h3";
import { createApp, createError, defineEventHandler } from "h3";
import { makeApiary } from "open-apiary";

import { callerOf } from "./auth.ts";

/** The path that the API mounts at. The `servers` of the document name it. */
export const BASE = "/api";

/**
 * The service of the API, over the bundle and the document of the package.
 * It loads the module of an endpoint at the first request to its route.
 *
 * The server registers no service. The package holds the classes of the API
 * and of its presets, and the bundle carries them: the user directory, the
 * audit trail, and the clock of the preset.
 */
export const apiary = makeApiary(bundle, { document, challenge: "Bearer" });

/**
 * Makes the app. The API package is the whole of the API: this file only
 * hosts it. The router has one route for each endpoint of the service, and
 * fails here if a contract of the API has no class. With
 * the document, it also serves `/api/openapi.json` and `/api/docs`.
 */
export const makeApp = (): App => {
  const app = createApp();

  app.use(createApiaryRouter(apiary, { base: BASE, caller: callerOf }));

  // The router passes on what no route takes. This handler answers it.
  app.use(
    defineEventHandler(() => {
      throw createError({ statusCode: 404, statusMessage: "Not Found" });
    }),
  );

  return app;
};
