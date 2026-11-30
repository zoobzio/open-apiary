import { apiary } from "@open-apiary/schema";
import { z } from "zod";

/** An endpoint, beside the files that export none. */
export default apiary
  .GET("/health", {}, z.object({ ok: z.literal(true) }))
  .handle(() => ({ ok: true }));
