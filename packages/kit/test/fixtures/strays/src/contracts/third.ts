import { apiary } from "@open-apiary/schema";

/** A contract as the default export, and no contract by name. */
export default apiary.contract<{ tick(): void }>("ticker");
export const LIMIT = 3;
