import type { Clock } from "../types/clock";

import { ClockContract } from "../contracts/clock";

/** The clock of the system. A singleton. */
export default class SystemClock implements Clock {
  static readonly contract = ClockContract;

  now(): Date {
    return new Date();
  }
}
