import type { Context } from "open-apiary";
import type { Audit, Trail } from "../types/audit";

import { AuditContract, TrailContract } from "../contracts/audit";

/**
 * The audit trail of one call. Per lifetime: each call that resolves it builds
 * its own, from the context of the call, so it knows the caller. It holds
 * its notes until the handler ends, and `dispose` writes them to the trail
 * of the server, which it resolved from the same context.
 */
export default class RequestAudit implements Audit {
  static readonly contract = AuditContract;
  static readonly perLifetime = true;

  private readonly notes: string[] = [];
  private readonly subject: string;
  private readonly trail: Trail;

  constructor(ctx: Context) {
    this.subject = ctx.caller?.subject ?? "anonymous";
    this.trail = ctx.resolve(TrailContract);
  }

  note(action: string): void {
    this.notes.push(`${this.subject}: ${action}`);
  }

  dispose(): void {
    this.trail.write(this.notes);
  }
}
