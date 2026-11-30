import { apiary } from "open-apiary";
import { z } from "zod";

/**
 * Says who calls. The endpoint has no scope and requires a caller: a
 * request with none is a 401, and the handler runs with one that is always
 * there. `withAuth` comes before `handle`, so the handler is typed for it.
 */
export default apiary
  .GET(
    "/me",
    {},
    z.object({ subject: z.string(), scopes: z.array(z.string()) }),
  )
  .withAuth()
  .handle((ctx) => ({
    subject: ctx.caller.subject,
    scopes: [...ctx.caller.scopes],
  }))
  .withTags("system")
  .withSpec({ summary: "The caller" });
