import { apiary } from "@open-apiary/schema";

export class Missing extends apiary.error("missing", 404) {}
export class Shared extends apiary.error("shared", 409) {}
