/**
 * The audit trail of one call. It knows the caller, so a handler notes only
 * the action.
 */
export interface Audit {
  note(action: string): void;
}

/** The audit trail of the server: what every call noted. */
export interface Trail {
  write(notes: readonly string[]): void;
  read(): string[];
}
