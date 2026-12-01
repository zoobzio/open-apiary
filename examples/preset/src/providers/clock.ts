import type { Clock } from "../types/clock";

import { ClockContract } from "../contracts/clock";

/**
 * The clock of the system. A singleton: one for the server. The file is the
 * whole of the provider: the build finds the class here, and the static
 * `contract` says which contract it fills. An API that takes the preset
 * puts a class of its own under the contract only to replace this one.
 */
export default class SystemClock implements Clock {
  static readonly contract = ClockContract;

  now(): Date {
    return new Date();
  }
}
