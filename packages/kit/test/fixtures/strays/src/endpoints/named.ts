import { apiary } from "@open-apiary/schema";
import { z } from "zod";

/** An endpoint as a named export: the file has no default export. */
export const named = apiary
  .GET("/named", {}, z.object({ ok: z.literal(true) }))
  .handle(() => ({ ok: true }));
