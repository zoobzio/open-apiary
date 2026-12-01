import { Pinger } from "@fixture/preset/contracts";

/** The pinger of the consumer, in place of the one that the preset ships. */
export default class LoudPinger {
  static readonly contract = Pinger;

  ping(): string {
    return "PONG";
  }
}
