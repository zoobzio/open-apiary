import type { Disposal } from "./types";

import { CircularServiceError } from "./error";

/** Whether a value has a disposal hook. */
export const disposable = (value: unknown): value is Required<Disposal> =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Disposal).dispose === "function";

/**
 * Disposes the instances of a map, the last one built first, and empties the
 * map. A service is built after the services that it resolved in its
 * constructor, so it is disposed before them. Every instance is disposed
 * even when one fails.
 *
 * @throws The error of the one dispose that failed, or an `AggregateError`
 * of several.
 */
export const release = async (
  instances: Map<string, unknown>,
): Promise<void> => {
  const built = [...instances.values()].reverse();
  instances.clear();
  const errors: unknown[] = [];
  for (const instance of built) {
    if (!disposable(instance)) {
      continue;
    }
    try {
      await instance.dispose();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) {
    throw errors[0];
  }
  if (errors.length > 1) {
    throw new AggregateError(errors, "several services failed to dispose");
  }
};

/**
 * Builds one service. `stack` holds the keys of the services under
 * construction, so a service that needs itself is an error and not an
 * endless recursion. The key leaves the stack when `make` ends, whether it
 * returns or throws.
 *
 * @throws CircularServiceError when the key is on the stack already.
 */
export const build = <T>(stack: string[], key: string, make: () => T): T => {
  const at = stack.indexOf(key);
  if (at !== -1) {
    throw new CircularServiceError([...stack.slice(at), key]);
  }
  stack.push(key);
  try {
    return make();
  } finally {
    stack.pop();
  }
};
