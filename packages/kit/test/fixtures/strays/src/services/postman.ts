import { Mailer } from "../contracts/first";

/** A second class for the contract of `mailer.ts`. */
export default class Postman {
  static readonly contract = Mailer;
  send(): void {}
}
