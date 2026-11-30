/**
 * The clock of the API. A plain module: an endpoint imports it, and
 * open-apiary knows nothing of it. Code that every server runs the same way
 * needs no contract. The directory and the audit trail differ by server, so
 * they are contracts, in `../contracts.ts`.
 */
export const clock = {
  now: (): Date => new Date(),
};
