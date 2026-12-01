import { z } from "zod";

/** A file with a named export and no endpoint. */
export const named = z.object({ ok: z.literal(true) });
