import { apiary } from "open-apiary";
import { z } from "zod";

/**
 * No user has the id. The problem carries the id that the request named.
 * The build checks the class and exports it from `exceptions.mjs`, so a
 * package that layers over this one can throw or declare it.
 */
export class UserNotFound extends apiary.exception("user_not_found", 404, {
  extensions: z.object({ id: z.uuid() }),
}) {}
