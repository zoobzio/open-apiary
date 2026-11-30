import { Mailer } from "../contracts/first";

export default class SmtpMailer {
  static readonly contract = Mailer;
  send(): void {}
}
