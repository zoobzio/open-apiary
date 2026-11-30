import { apiary } from "@open-apiary/schema";

export const Mailer = apiary.contract<{ send(): void }>("mailer");
export const Shared = apiary.contract<{ run(): void }>("shared");
