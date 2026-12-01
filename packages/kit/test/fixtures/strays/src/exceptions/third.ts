import { apiary } from "@open-apiary/schema";

/** An exception as the default export, and no exception by name. */
export default class Hidden extends apiary.exception("hidden", 404) {}
export const LIMIT = 3;
