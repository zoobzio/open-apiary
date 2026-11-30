import { apiary } from "@open-apiary/schema";
import { z } from "zod";

import { ClockContract } from "../contracts/clock";

/** Reports that the API is up, with the time of the server. */
export default apiary
  .GET("/health", {}, z.object({ ok: z.literal(true), time: z.iso.datetime() }))
  .handle((ctx) => ({
    ok: true,
    time: ctx.resolve(ClockContract).now().toISOString(),
  }))
  .withTags("system")
  .withSpec({ summary: "Health check" });
