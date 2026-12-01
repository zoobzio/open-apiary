import { ClockContract } from "@open-apiary/example-preset/contracts";
import { apiary } from "open-apiary";
import { z } from "zod";

/**
 * Reports that the API is up, with the time of the server. The clock is a
 * provider of the preset: the preset names it by contract and ships its
 * class, and a handler of this API resolves the same one.
 */
export default apiary
  .GET("/health", {}, z.object({ ok: z.literal(true), time: z.iso.datetime() }))
  .handle((ctx) => ({
    ok: true,
    time: ctx.resolve(ClockContract).now().toISOString(),
  }))
  .withTags("system")
  .withSpec({ summary: "Health check" });
