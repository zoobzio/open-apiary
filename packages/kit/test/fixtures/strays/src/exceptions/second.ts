import { apiary } from "@open-apiary/schema";
import { z } from "zod";

/** The name of an export of `first.ts`, and the code of its other exception. */
export class Shared extends apiary.exception("other", 409) {}
export class Absent extends apiary.exception("missing", 410) {}

/** A status that no exception has, and a header that is not in lower case. */
export class Fine extends apiary.exception("fine", 200) {}
export class Loud extends apiary.exception("loud", 429, {
  headers: z.object({ "Retry-After": z.string() }),
}) {}
