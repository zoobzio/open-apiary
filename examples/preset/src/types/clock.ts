/**
 * The clock of the server. The interface is all that an API knows of the
 * service: the contract names it, a class under `services/` implements it,
 * and a handler calls it.
 */
export interface Clock {
  now(): Date;
}
