import { apiary } from "@open-apiary/schema";

/** An error as the default export, and no error by name. */
export default class Hidden extends apiary.error("hidden", 404) {}
export const LIMIT = 3;
