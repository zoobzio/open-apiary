import type { Caller } from "open-apiary";

const notes: string[] = [];

/** The audit trail of the API, in memory. */
export const audit = {
  note(caller: Caller, action: string): void {
    notes.push(`${String(caller.subject ?? "anonymous")}: ${action}`);
  },

  trail(): readonly string[] {
    return notes;
  },
};
