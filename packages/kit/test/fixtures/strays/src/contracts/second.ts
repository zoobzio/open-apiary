import { apiary } from "@open-apiary/schema";

/** The name of an export of `first.ts`, and the key of its other contract. */
export const Shared = apiary.contract<{ run(): void }>("other");
export const Postman = apiary.contract<{ send(): void }>("mailer");
