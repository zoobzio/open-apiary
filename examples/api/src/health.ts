import { apiary } from "open-apiary";
import { z } from "zod";

import { clock } from "./services/clock";

/** Reports that the API is up, with the time of the server. */
export default apiary
  .GET("/health", {}, z.object({ ok: z.literal(true), time: z.iso.datetime() }))
  .handle(() => ({ ok: true, time: clock.now().toISOString() }))
  .withTags("system")
  .withSpec({ summary: "Health check" });
