import type { ApiaryException } from "@open-apiary/schema";
import type { OutputIssue } from "./types";

/**
 * Thrown by `invoke` when the endpoint has no handler. `apiary build` rejects
 * such an endpoint, so the error shows an endpoint that no build checked.
 * `id` holds the operation id.
 */
export class UnhandledEndpointError extends Error {
  readonly id: string;

  constructor(id: string) {
    super(`the endpoint "${id}" has no handler — call .handle()`);
    this.name = "UnhandledEndpointError";
    this.id = id;
  }
}

/**
 * Thrown by `invoke` when the value of the handler fails the output
 * validator. It is no `ApiaryException`: the fault is in the API and not in the
 * request, so `respond` answers with a 500 that says nothing of it.
 * `issues` holds what the validator found.
 */
export class InvalidOutputError extends Error {
  readonly issues: readonly OutputIssue[];

  constructor(issues: readonly OutputIssue[]) {
    super(
      `the output is invalid —\n${issues.map((issue) => `  ${issue.pointer}: ${issue.detail}`).join("\n")}`,
    );
    this.name = "InvalidOutputError";
    this.issues = issues;
  }
}

/**
 * Reported by `respond` when a handler throws an `ApiaryException` that its
 * endpoint does not declare. The answer of the call is a 500. `id` holds
 * the operation id, and `cause` the exception of the handler.
 */
export class UndeclaredExceptionError extends Error {
  readonly id: string;

  constructor(id: string, cause: ApiaryException) {
    super(
      `the endpoint "${id}" threw the exception "${cause.code}" (${cause.status}), which it does not declare — add its class to .withExceptions()`,
      { cause },
    );
    this.name = "UndeclaredExceptionError";
    this.id = id;
  }
}

/**
 * Reported by `respond` when the extensions of a thrown exception fail the
 * validator of its class. The answer of the call is a 500. `id` holds the
 * operation id, and `cause` the exception of the handler.
 */
export class InvalidExtensionsError extends Error {
  readonly id: string;

  constructor(id: string, cause: ApiaryException, reason: string) {
    super(
      `the endpoint "${id}" threw the exception "${cause.code}" with extensions that its class rejects — ${reason}`,
      { cause },
    );
    this.name = "InvalidExtensionsError";
    this.id = id;
  }
}

/**
 * Reported by `respond` when the headers of a thrown exception fail the
 * validator of its class. The answer of the call is a 500. `id` holds the
 * operation id, and `cause` the exception of the handler.
 */
export class InvalidHeadersError extends Error {
  readonly id: string;

  constructor(id: string, cause: ApiaryException, reason: string) {
    super(
      `the endpoint "${id}" threw the exception "${cause.code}" with headers that its class rejects — ${reason}`,
      { cause },
    );
    this.name = "InvalidHeadersError";
    this.id = id;
  }
}

/**
 * Thrown by an {@link Apiary} service for an id that names no endpoint of
 * its bundle. `id` holds the operation id.
 */
export class UnknownEndpointError extends Error {
  readonly id: string;

  constructor(id: string) {
    super(`the bundle has no endpoint "${id}"`);
    this.name = "UnknownEndpointError";
    this.id = id;
  }
}

/**
 * Thrown by an {@link Apiary} service when the route module of an endpoint
 * loads and its default export is not an endpoint. `id` holds the operation
 * id.
 */
export class InvalidRouteModuleError extends Error {
  readonly id: string;

  constructor(id: string) {
    super(`the route module of "${id}" has no endpoint as its default export`);
    this.name = "InvalidRouteModuleError";
    this.id = id;
  }
}

/**
 * Thrown by the service when a contract of the bundle has no class: no
 * service of the API or of its presets fills it. `contracts` holds the key
 * of each one. An integration checks at startup, so the error names every
 * such contract before the first request, and not one at the first resolve.
 */
export class UnfilledContractsError extends Error {
  readonly contracts: readonly string[];

  constructor(contracts: readonly string[]) {
    super(
      `no service fills the ${contracts.length === 1 ? "contract" : "contracts"} ${contracts.map((key) => `"${key}"`).join(", ")} — add a class under \`services/\` whose static \`contract\` is the contract`,
    );
    this.name = "UnfilledContractsError";
    this.contracts = contracts;
  }
}
