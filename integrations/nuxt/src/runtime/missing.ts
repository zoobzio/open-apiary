import type { EventHandler } from "h3";

import { createError, defineEventHandler } from "h3";

/**
 * Answers a request under the base that no endpoint takes: a path with no
 * route, or a method that its route does not have. Without this handler,
 * such a request would reach the page renderer of Nuxt and get an HTML page.
 */
const handler: EventHandler = defineEventHandler(() => {
  throw createError({ statusCode: 404, statusMessage: "Not Found" });
});

export default handler;
