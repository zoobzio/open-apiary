import { apiary } from "@open-apiary/schema";
import { z } from "zod";

/** The name of an export of `first.ts`, and the code of its other error. */
export class Shared extends apiary.error("other", 409) {}
export class Absent extends apiary.error("missing", 410) {}

/** A status that no error has, and a header that is not in lower case. */
export class Fine extends apiary.error("fine", 200) {}
export class Loud extends apiary.error("loud", 429, {
  headers: z.object({ "Retry-After": z.string() }),
}) {}
