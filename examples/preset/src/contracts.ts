import { apiary } from "open-apiary";

/**
 * The clock of the server. The preset fills the contract by itself, in
 * `./services.ts`, and a handler of any API that takes the preset resolves
 * it too.
 */
export interface Clock {
  now(): Date;
}
export const Clock = apiary.contract<Clock>("clock");
