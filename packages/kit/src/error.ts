/**
 * Thrown when no config file exists at the path of the build. `path` holds the
 * path that the build checked.
 */
export class MissingConfigError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`@open-apiary/kit: no config file at ${path}`);
    this.name = "MissingConfigError";
    this.path = path;
  }
}

/**
 * Thrown when a config file loads but its default export is not a config.
 * `path` holds the path of the file.
 */
export class MalformedConfigError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(
      `@open-apiary/kit: ${path} must default-export a config (defineConfig({ … }))`,
    );
    this.name = "MalformedConfigError";
    this.path = path;
  }
}

/**
 * Thrown when a config breaks a rule of the kit. Examples are a source that
 * is not a directory, an output directory outside the project root, and a
 * security scheme that the components do not declare. `issues` holds every
 * issue found.
 */
export class InvalidConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    const lines = issues.map((issue) => `  ${issue}`).join("\n");
    super(`@open-apiary/kit: the config is invalid —\n${lines}`);
    this.name = "InvalidConfigError";
    this.issues = issues;
  }
}

/**
 * Thrown when the source breaks a rule of the kit. Examples are a file under
 * `endpoints/` that exports no endpoint, a file under `providers/` that
 * exports no provider class, two providers for one contract, an endpoint
 * with no handler, two endpoints on one method and route, a `path` validator
 * that does not match the parameters of the route, two endpoints with one
 * operation id, an operation id that cannot name a file, and a validator
 * with no JSON Schema form. `issues` holds every issue found. Each issue names the file.
 */
export class InvalidSourceError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    const lines = issues.map((issue) => `  ${issue}`).join("\n");
    super(`@open-apiary/kit: the source is invalid —\n${lines}`);
    this.name = "InvalidSourceError";
    this.issues = issues;
  }
}

/**
 * Thrown when a preset of the config cannot join the build. Examples are a
 * package that the project does not depend on, a package with no manifest,
 * and a route module that is not the endpoint its manifest lists. `preset`
 * holds the name of the package.
 */
export class InvalidPresetError extends Error {
  readonly preset: string;

  constructor(preset: string, reason: string, options?: ErrorOptions) {
    super(`@open-apiary/kit: the preset "${preset}" ${reason}`, options);
    this.name = "InvalidPresetError";
    this.preset = preset;
  }
}

/**
 * Thrown when the `package.json` of the project does not export what the
 * build writes, so a consumer of the package could not import it. `missing`
 * holds each file that no entry of `exports` points at. `exports` holds the
 * entries that the build expects.
 */
export class InvalidPackageError extends Error {
  readonly missing: string[];
  readonly exports: Record<string, unknown>;

  constructor(missing: string[], exports: Record<string, unknown>) {
    const lines = missing.map((file) => `  ${file}`).join("\n");
    super(
      `@open-apiary/kit: the \`exports\` of package.json point at no —\n${lines}\nThe build writes these files, and a consumer imports them. Set:\n"exports": ${JSON.stringify(exports, null, 2)}`,
    );
    this.name = "InvalidPackageError";
    this.missing = missing;
    this.exports = exports;
  }
}
