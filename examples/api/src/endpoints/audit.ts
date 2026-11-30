import { apiary } from "open-apiary";
import { z } from "zod";

import { TrailContract } from "../contracts/audit";

/** Lists what the calls of the API noted, the oldest first. */
export default apiary
  .GET("/audit", {}, z.array(z.string()))
  .handle((ctx) => ctx.resolve(TrailContract).read())
  .withScopes("audit:read")
  .withTags("system")
  .withSpec({ summary: "Audit trail" });
