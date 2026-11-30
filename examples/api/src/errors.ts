import { apiary } from "open-apiary";
import { z } from "zod";

/**
 * No user has the id. The problem carries the id that the request named.
 * The file is outside the layout, as `schemas.ts` is: the endpoints that
 * declare the error import it.
 */
export class UserNotFound extends apiary.error("user_not_found", 404, {
  extensions: z.object({ id: z.uuid() }),
}) {}
