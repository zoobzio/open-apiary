import { apiary } from "@open-apiary/schema";
import { z } from "zod";

/** The one endpoint of a file with no default export. */
export const ping = apiary
  .GET("/ping", {}, z.object({ ok: z.literal(true) }))
  .handle(() => ({ ok: true }));
