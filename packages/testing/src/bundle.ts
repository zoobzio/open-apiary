import type {
  AnyEndpoint,
  Apiary,
  ApiaryOptions,
  BundleEntry,
  Caller,
} from "open-apiary";

import { DEFINITION, makeApiary } from "open-apiary";

/** The bundle that {@link mockBundle} makes: one entry for each endpoint, typed by it. */
export interface MockBundle<E extends { readonly [id: string]: AnyEndpoint }> {
  readonly endpoints: { readonly [K in keyof E]: BundleEntry<E[K]> };
}

/**
 * Makes a bundle from endpoints, in the shape that `apiary build` writes as
 * the default export of a package. Each key is the operation id. Each entry
 * has the data of its endpoint and a `load` that resolves to the endpoint as
 * a route module, so a test can hand it to an integration with no build.
 *
 * ```ts
 * const bundle = mockBundle({ getHealth: health });
 * const { default: endpoint } = await bundle.endpoints.getHealth.load();
 * ```
 *
 * @param endpoints - The endpoints, by operation id.
 */
export const mockBundle = <E extends { readonly [id: string]: AnyEndpoint }>(
  endpoints: E,
): MockBundle<E> => {
  const entries: { [id: string]: BundleEntry } = {};
  for (const [id, endpoint] of Object.entries(endpoints)) {
    const { method, route, status, scopes, tags } = endpoint[DEFINITION];
    entries[id] = {
      id,
      method,
      route,
      status,
      scopes: [...scopes],
      tags: [...tags],
      load: () => Promise.resolve({ default: endpoint }),
    };
  }
  return { endpoints: entries } as MockBundle<E>;
};

/**
 * Makes an `Apiary` service over endpoints, with no build: `makeApiary` over
 * the bundle that {@link mockBundle} makes. Each key is the operation id.
 *
 * ```ts
 * const apiary = mockApiary({ getHealth: health });
 * const { status, body } = await apiary.respond("getHealth", {}, mockCaller());
 * ```
 *
 * @param endpoints - The endpoints, by operation id.
 * @param options - The options of `makeApiary`.
 */
export const mockApiary = <E extends { readonly [id: string]: AnyEndpoint }>(
  endpoints: E,
  options: ApiaryOptions = {},
): Apiary<MockBundle<E>> => makeApiary(mockBundle(endpoints), options);

/**
 * Makes a caller with the given scopes. `rest` adds any other member, such as
 * the subject of a token.
 *
 * ```ts
 * await apiary.invoke("getUsersById", { path: { id } }, mockCaller(["users:read"]));
 * ```
 */
export const mockCaller = (
  scopes: readonly string[] = [],
  rest: Record<string, unknown> = {},
): Caller => {
  return { ...rest, scopes };
};
