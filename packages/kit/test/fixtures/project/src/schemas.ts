import { z } from "zod";

/**
 * The validators of the fixture. The file is outside the layout, so the scan
 * never imports it: it reaches the output through the endpoints.
 */
export const User = z.object({
  id: z.uuid(),
  name: z.string().min(1),
});

export type User = z.output<typeof User>;

/** The body of an error response. */
export const Problem = z.object({
  error: z.string(),
  message: z.string(),
});
