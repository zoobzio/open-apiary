/**
 * The clock of the API. A plain module: an endpoint imports what it needs,
 * and open-apiary knows nothing of it.
 */
export const clock = {
  now: (): Date => new Date(),
};
