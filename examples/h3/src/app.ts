import type { App } from "h3";

import bundle from "@open-apiary/example-api";
import { Audit, Users } from "@open-apiary/example-api/contracts";
import document from "@open-apiary/example-api/openapi.json" with { type: "json" };
import { createApiaryRouter } from "@open-apiary/h3";
import { createApp, createError, defineEventHandler } from "h3";
import { makeApiary } from "open-apiary";

import { callerOf } from "./auth.ts";
import { MemoryUsers, RequestAudit } from "./services.ts";

/** The path that the API mounts at. The `servers` of the document name it. */
export const BASE = "/api";

/**
 * The service of the API, over the bundle and the document of the package.
 * It loads the module of an endpoint at the first request to its route.
 *
 * The API names its services by contract, and this server says what each one
 * is. The directory is a singleton. The audit trail is built for each
 * request.
 */
export const apiary = makeApiary(bundle, { document })
  .register(Users, MemoryUsers)
  .register(Audit, RequestAudit);

/**
 * Makes the app. The API package is the whole of the API: this file only
 * hosts it. The router has one route for each endpoint of the service. With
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
