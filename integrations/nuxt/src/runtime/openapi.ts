import type { EventHandler } from "h3";

import { defineEventHandler } from "h3";

import document from "#open-apiary/openapi";

/** Serves the OpenAPI document of the package. */
const handler: EventHandler = defineEventHandler(() => document);

export default handler;
