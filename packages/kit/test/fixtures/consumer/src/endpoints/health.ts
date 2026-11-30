import { apiary } from "@open-apiary/schema";
import { z } from "zod";

/** Takes the place of the health endpoint of the preset. */
export default apiary
  .GET("/health", {}, z.object({ ok: z.literal(true) }))
  .handle(() => ({ ok: true }))
  .withSpec({ summary: "Health of the consumer" });
