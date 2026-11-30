import type { Contract } from "./types";

/**
 * Makes the contract of a service. The type parameter is the interface that
 * the service satisfies. The key names the service in the container, so it
 * is unique in an API.
 *
 * ```ts
 * export interface Users {
 *   find(id: string): User | undefined;
 * }
 * export const Users = contract<Users>("users");
 * ```
 *
 * @param key - The key of the service.
 * @throws TypeError when the key is empty.
 */
export const contract = <T>(key: string): Contract<T> => {
  if (typeof key !== "string" || key === "") {
    throw new TypeError("the key of a contract is a string that is not empty");
  }
  return Object.freeze({ key });
};
