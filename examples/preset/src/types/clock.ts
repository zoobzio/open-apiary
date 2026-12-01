/**
 * The clock of the server. The interface is all that an API knows of the
 * provider: the contract names it, a class under `providers/` implements it,
 * and a handler calls it.
 */
export interface Clock {
  now(): Date;
}
