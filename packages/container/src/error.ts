/**
 * Thrown by `resolve` for a contract that no class is registered under.
 * `key` holds the key of the contract.
 */
export class UnregisteredProviderError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(`no provider is registered under "${key}" — call register()`);
    this.name = "UnregisteredProviderError";
    this.key = key;
  }
}

/**
 * Thrown by `register` for a contract that has a registered class already,
 * and by `register` and `provide` for a contract whose singleton a resolve
 * built already. `key` holds the key of the contract.
 */
export class DuplicateProviderError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(`a provider is registered under "${key}" already`);
    this.name = "DuplicateProviderError";
    this.key = key;
  }
}

/**
 * Thrown by `resolve` when a provider needs itself to be built. `path` holds
 * the keys of the cycle, from the provider to itself.
 */
export class CircularProviderError extends Error {
  readonly path: readonly string[];

  constructor(path: readonly string[]) {
    super(`the providers depend on each other: ${path.join(" → ")}`);
    this.name = "CircularProviderError";
    this.path = path;
  }
}

/**
 * Thrown by `resolve` when a singleton asks for a per-lifetime provider. The
 * singleton outlives the lifetime, so it would hold the provider of one request
 * for every later one. `key` holds the key of the per-lifetime provider.
 */
export class CaptiveProviderError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(
      `the per-lifetime provider "${key}" resolves only in a lifetime — a singleton cannot hold it`,
    );
    this.name = "CaptiveProviderError";
    this.key = key;
  }
}

/**
 * Thrown by `resolve` and `register` after a dispose. `what` tells whether
 * the container or one lifetime of it is disposed.
 */
export class DisposedError extends Error {
  readonly what: "container" | "lifetime";

  constructor(what: "container" | "lifetime") {
    super(`the ${what} is disposed`);
    this.name = "DisposedError";
    this.what = what;
  }
}
