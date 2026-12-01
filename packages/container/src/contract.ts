import type { Contract } from "./types";

/**
 * Makes the contract of a provider. The type parameter is the interface that
 * the provider satisfies. The key names the provider in the container, so it
 * is unique in an API.
 *
 * ```ts
 * export interface Users {
 *   find(id: string): User | undefined;
 * }
 * export const Users = contract<Users>("users");
 * ```
 *
 * @param key - The key of the provider.
 * @throws TypeError when the key is empty.
 */
export const contract = <T>(key: string): Contract<T> => {
  if (typeof key !== "string" || key === "") {
    throw new TypeError("the key of a contract is a string that is not empty");
  }
  return Object.freeze({ key });
};
