import type { Trail } from "../types/audit";

import { TrailContract } from "../contracts/audit";

/** The audit trail of the server, in memory. A singleton. */
export default class MemoryTrail implements Trail {
  static readonly contract = TrailContract;

  private readonly notes: string[] = [];

  write(notes: readonly string[]): void {
    this.notes.push(...notes);
  }

  read(): string[] {
    return [...this.notes];
  }
}
