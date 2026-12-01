/**
 * Thrown by `resolve` for a contract that no class is registered under.
 * `key` holds the key of the contract.
 */
export class UnregisteredServiceError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(`no service is registered under "${key}" — call register()`);
    this.name = "UnregisteredServiceError";
    this.key = key;
  }
}

/**
 * Thrown by `register` for a contract that has a registered class already,
 * and by `register` and `provide` for a contract whose singleton a resolve
 * built already. `key` holds the key of the contract.
 */
export class DuplicateServiceError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(`a service is registered under "${key}" already`);
    this.name = "DuplicateServiceError";
    this.key = key;
  }
}

/**
 * Thrown by `resolve` when a service needs itself to be built. `path` holds
 * the keys of the cycle, from the service to itself.
 */
export class CircularServiceError extends Error {
  readonly path: readonly string[];

  constructor(path: readonly string[]) {
    super(`the services depend on each other: ${path.join(" → ")}`);
    this.name = "CircularServiceError";
    this.path = path;
  }
}

/**
 * Thrown by `resolve` when a singleton asks for a per-lifetime service. The
 * singleton outlives the lifetime, so it would hold the service of one request
 * for every later one. `key` holds the key of the per-lifetime service.
 */
export class CaptiveServiceError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(
      `the per-lifetime service "${key}" resolves only in a lifetime — a singleton cannot hold it`,
    );
    this.name = "CaptiveServiceError";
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
