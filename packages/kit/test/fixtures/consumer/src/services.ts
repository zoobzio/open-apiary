import { Pinger } from "@fixture/preset/contracts";
import { apiary } from "@open-apiary/schema";

/** The pinger of the consumer, in place of the one that the preset ships. */
export class LoudPinger {
  ping(): string {
    return "PONG";
  }
}

export default apiary.services().provide(Pinger, LoudPinger);
