import type { Clock } from "../types/clock";

import { apiary } from "open-apiary";

/**
 * The contract of the clock. The preset fills it by itself, in
 * `../providers/clock.ts`, and a handler of any API that takes the preset
 * resolves it too.
 */
export const ClockContract = apiary.contract<Clock>("clock");
