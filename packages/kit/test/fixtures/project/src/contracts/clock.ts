import type { Clock } from "../types/clock";

import { apiary } from "@open-apiary/schema";

/** The contract of the clock. */
export const ClockContract = apiary.contract<Clock>("clock");
