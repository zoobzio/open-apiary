import type { Clock as ClockService } from "./contracts";

import { apiary } from "open-apiary";

import { Clock } from "./contracts";

/** The clock of the system. A singleton: one for the server. */
export class SystemClock implements ClockService {
  now(): Date {
    return new Date();
  }
}

/**
 * The services of the preset: the class of each contract that it fills by
 * itself. A server that hosts the preset registers nothing for them, and
 * registers a class of its own under `Clock` only to replace this one.
 */
export default apiary.services().provide(Clock, SystemClock);
