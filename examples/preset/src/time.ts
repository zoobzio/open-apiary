import { apiary } from "open-apiary";
import { z } from "zod";

import { Clock } from "./contracts";

/** Returns the time of the server. */
export default apiary
  .GET("/time", {}, z.object({ time: z.iso.datetime() }))
  .handle((ctx) => ({ time: ctx.resolve(Clock).now().toISOString() }))
  .withTags("system")
  .withSpec({ summary: "Server time" });
