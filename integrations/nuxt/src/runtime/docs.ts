import type { EventHandler } from "h3";

import { page } from "@open-apiary/h3";
import { defineEventHandler, setHeader } from "h3";

import { base } from "#open-apiary/options";

/** Serves the Scalar page, pointed at the document under `base`. */
const handler: EventHandler = defineEventHandler((event) => {
  setHeader(event, "content-type", "text/html; charset=utf-8");
  return page(`${base}/openapi.json`);
});

export default handler;
