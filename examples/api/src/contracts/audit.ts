import type { Audit, Trail } from "../types/audit";

import { apiary } from "open-apiary";

/** The contract of the audit trail of one call. */
export const AuditContract = apiary.contract<Audit>("audit");

/** The contract of the audit trail of the server. */
export const TrailContract = apiary.contract<Trail>("trail");
