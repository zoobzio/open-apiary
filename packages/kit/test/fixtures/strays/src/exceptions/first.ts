import { apiary } from "@open-apiary/schema";

export class Missing extends apiary.exception("missing", 404) {}
export class Shared extends apiary.exception("shared", 409) {}
