import { apiary } from "open-apiary";
import { z } from "zod";

import { ClockContract } from "../contracts/clock";

/** Returns the time of the server. */
export default apiary
  .GET("/time", {}, z.object({ time: z.iso.datetime() }))
  .handle((ctx) => ({ time: ctx.resolve(ClockContract).now().toISOString() }))
  .withTags("system")
  .withSpec({ summary: "Server time" });
