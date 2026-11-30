import type { Issue } from "./types";

import { ApiaryError } from "@open-apiary/schema";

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
 * Thrown by `invoke` when the caller lacks a scope of the endpoint. The
 * status is 403. `scopes` holds the scopes of the endpoint.
 */
export class ForbiddenError extends ApiaryError {
  readonly scopes: readonly string[];

  constructor(scopes: readonly string[]) {
    super(403, `the caller lacks a scope of: ${scopes.join(", ")}`, {
      error: "forbidden",
      scopes,
    });
    this.name = "ForbiddenError";
    this.scopes = scopes;
  }
}

/**
 * Thrown by `invoke` when a part of the input fails its validator. The status
 * is 400. `issues` holds every issue of every part. The body lists them.
 */
export class InvalidInputError extends ApiaryError {
  readonly issues: readonly Issue[];

  constructor(issues: readonly Issue[]) {
    super(400, `the input is invalid —\n${describe(issues)}`, {
      error: "invalid_input",
      issues,
    });
    this.name = "InvalidInputError";
    this.issues = issues;
  }
}

/**
 * Thrown by `invoke` when the value of the handler fails the output
 * validator. The status is 500. The body does not list the issues, since
 * they describe the API and not the request. `issues` holds them.
 */
export class InvalidOutputError extends ApiaryError {
  readonly issues: readonly Issue[];

  constructor(issues: readonly Issue[]) {
    super(500, `the output is invalid —\n${describe(issues)}`, {
      error: "invalid_output",
    });
    this.name = "InvalidOutputError";
    this.issues = issues;
  }
}

/** Formats issues as indented lines. */
const describe = (issues: readonly Issue[]): string => {
  return issues
    .map(
      (issue) => `  ${[issue.part, ...issue.path].join(".")}: ${issue.message}`,
    )
    .join("\n");
};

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
