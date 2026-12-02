import type { ExceptionSpec } from "@open-apiary/schema";
import type { z } from "zod";
import type { Identified, KitConfig } from "./types";

import {
  exceptionsOf,
  InternalException,
  isExceptionClass,
  PROBLEM_TYPE,
  requiresCaller,
  REASONS,
  RESERVED,
} from "@open-apiary/schema";
import { z as zod } from "zod";

import { OPENAPI_VERSION } from "./constant";
import { InvalidSourceError } from "./error";
import { merge, record } from "./util";
import { whereOf } from "./validate";

/** The location of a parameter in a request. */
type Location = "path" | "query" | "header";

/** Whether a validator is read as what a request sends or what a response holds. */
type Io = "input" | "output";

/** A JSON Schema, as a record. */
type Schema = Record<string, unknown>;

/** The start of a reference that zod writes to a named validator. */
const DEFS = "#/$defs/";

/** The start of a reference to a schema of the components. */
const COMPONENTS = "#/components/schemas/";

/** The id that a zod reference names, or `undefined` for any other value. */
const idOf = (ref: unknown): string | undefined =>
  typeof ref === "string" && ref.startsWith(DEFS)
    ? ref.slice(DEFS.length)
    : undefined;

/** Calls `visit` with each reference of a schema, at every depth. */
const references = (node: unknown, visit: (ref: string) => void): void => {
  if (Array.isArray(node)) {
    for (const member of node) {
      references(member, visit);
    }
  } else if (record(node)) {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") {
        visit(value);
      } else {
        references(value, visit);
      }
    }
  }
};

/**
 * The models of a build: the validators that have a name, which is the `id`
 * of their zod metadata, such as `z.object({ … }).meta({ id: "User" })`.
 * Each one becomes a schema under `components.schemas`, and every place
 * that uses it refers to that schema.
 *
 * A model takes the name of its id. A request and a response can read one
 * validator in two ways: a member with a default is optional in a request
 * and present in a response. When the two differ, the response keeps the
 * id, and the request takes the id with `Input` after it.
 */
class Models {
  readonly #converted = new Map<z.ZodType, Partial<Record<Io, Schema>>>();
  readonly #defs: Record<Io, Map<string, Schema>> = {
    input: new Map(),
    output: new Map(),
  };
  #split = new Set<string>();

  /**
   * Converts a validator, and keeps the named validators that it reaches.
   * The schema that returns still has the references of zod.
   *
   * @throws When a validator refers to itself and has no name, or when two
   * validators share a name.
   */
  #convert(validator: z.ZodType, io: Io, inline: boolean): Schema {
    const known = this.#converted.get(validator)?.[io];
    let schema: Schema;
    if (known === undefined) {
      schema = zod.toJSONSchema(validator, { io });
      delete schema.$schema;
      this.#converted.set(validator, {
        ...this.#converted.get(validator),
        [io]: schema,
      });
    } else {
      schema = known;
    }
    const { $defs, ...rest } = schema;
    const defs = record($defs) ? $defs : {};

    let root: Schema = rest;
    const id = idOf(rest.$ref);
    if (inline && id !== undefined && record(defs[id])) {
      root = { ...defs[id], ...rest };
      delete root.$ref;
    }

    // Keep the named validators that the schema reaches, and no other.
    const reached = new Set<string>();
    const reach = (node: unknown): void => {
      references(node, (ref) => {
        const name = idOf(ref);
        if (name === undefined || name.startsWith("__schema")) {
          throw new Error(
            'a validator that refers to itself needs a name — give it one with `.meta({ id: "Name" })`',
          );
        }
        if (!reached.has(name)) {
          reached.add(name);
          reach(defs[name]);
        }
      });
    };
    reach(root);

    for (const name of reached) {
      const def = defs[name];
      if (!record(def)) {
        continue;
      }
      const other = this.#defs[io].get(name);
      if (
        other !== undefined &&
        JSON.stringify(other) !== JSON.stringify(def)
      ) {
        throw new Error(
          `two validators have the id "${name}" — the id of a validator is the name of its model, and a model has one definition`,
        );
      }
      this.#defs[io].set(name, def);
    }
    return root;
  }

  /** The name of the component of a model, for one way of reading it. */
  #nameOf(id: string, io: Io): string {
    return io === "input" && this.#split.has(id) ? `${id}Input` : id;
  }

  /** Copies a schema, with each reference of zod made a reference to a component. */
  #refer(node: unknown, io: Io): unknown {
    if (Array.isArray(node)) {
      return node.map((member) => this.#refer(member, io));
    }
    if (!record(node)) {
      return node;
    }
    const copy: Schema = {};
    for (const [key, value] of Object.entries(node)) {
      const id = key === "$ref" ? idOf(value) : undefined;
      copy[key] =
        id === undefined
          ? this.#refer(value, io)
          : `${COMPONENTS}${this.#nameOf(id, io)}`;
    }
    return copy;
  }

  /**
   * The JSON Schema of a validator, with the `$schema` member removed. A
   * named validator in it, at any depth, is a reference to its component.
   *
   * @throws When a validator has no JSON Schema form, when one refers to
   * itself and has no name, or when two validators share a name.
   */
  schema(validator: z.ZodType, io: Io): Schema {
    return this.#refer(this.#convert(validator, io, false), io) as Schema;
  }

  /**
   * The JSON Schema of a validator of an object whose members the document
   * lists one by one: the parameters, the headers, and the extensions. It is
   * as `schema` makes it, but a name of the object itself makes no model.
   */
  members(validator: z.ZodType, io: Io): Schema {
    return this.#refer(this.#convert(validator, io, true), io) as Schema;
  }

  /**
   * Settles the names of the models, after every validator of the build is
   * converted. Returns whether a request model took a name of its own, which
   * changes the references of the schemas made before.
   *
   * @throws When the name of a request model is the id of another model.
   */
  settle(): boolean {
    const { input, output } = this.#defs;
    const split = new Set<string>();
    for (const [id, def] of input) {
      const other = output.get(id);
      if (
        other !== undefined &&
        JSON.stringify(other) !== JSON.stringify(def)
      ) {
        split.add(id);
      }
    }
    // A model that both sides use, and that reaches a split model, splits too.
    for (let grew = true; grew;) {
      grew = false;
      for (const [id, def] of input) {
        if (split.has(id) || !output.has(id)) {
          continue;
        }
        references(def, (ref) => {
          if (split.has(idOf(ref) ?? "")) {
            split.add(id);
            grew = true;
          }
        });
      }
    }
    for (const id of split) {
      if (input.has(`${id}Input`) || output.has(`${id}Input`)) {
        throw new Error(
          `the model "${id}" differs between a request and a response, so its request form is named "${id}Input" — but another validator has that id`,
        );
      }
    }
    this.#split = split;
    return split.size > 0;
  }

  /** The schema of each model, by the name of its component. */
  components(): Map<string, Schema> {
    const components = new Map<string, Schema>();
    for (const io of ["output", "input"] as const) {
      for (const [id, def] of this.#defs[io]) {
        const name = this.#nameOf(id, io);
        if (!components.has(name)) {
          components.set(name, this.#refer(def, io) as Schema);
        }
      }
    }
    return components;
  }
}

/**
 * Makes the parameters of one part. The part is a validator of an object.
 * Each property is one parameter. A path parameter is always required. Any
 * other parameter is required when the object requires it.
 *
 * The `description` and the `deprecated` of a property are those of the
 * parameter, where OpenAPI reads them, and leave its schema. A property
 * that is only a reference to a model takes them from the model, which
 * keeps them. Any other metadata, `examples` included, stays in the schema.
 */
const parameters = (
  validator: z.ZodObject,
  location: Location,
  models: Models,
): Record<string, unknown>[] => {
  const schema = models.members(validator, "input");
  const properties = record(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  return Object.entries(properties).map(([name, property]) => {
    const { description, deprecated, ...rest } = record(property)
      ? property
      : {};
    const model =
      typeof rest.$ref === "string" && rest.$ref.startsWith(COMPONENTS)
        ? models.components().get(rest.$ref.slice(COMPONENTS.length))
        : undefined;
    const described = description ?? model?.description;
    const retired = deprecated ?? model?.deprecated;
    return {
      name,
      in: location,
      required: location === "path" || required.includes(name),
      ...(typeof described === "string" && { description: described }),
      ...(typeof retired === "boolean" && { deprecated: retired }),
      schema: record(property) ? rest : property,
    };
  });
};

/** The description of a response: the reason phrase, or the status. */
const describe = (status: number): string =>
  REASONS[status] ?? `Response ${status}`;

/** Makes a response with a JSON body, or with no body for 204. */
const response = (
  status: number,
  validator: z.ZodType,
  models: Models,
): Record<string, unknown> => {
  if (status === 204) {
    return { description: describe(status) };
  }
  return {
    description: describe(status),
    content: {
      "application/json": { schema: models.schema(validator, "output") },
    },
  };
};

/**
 * The title, the schema, and the headers of each problem of a build, by
 * component name.
 */
type Problems = Map<
  string,
  {
    title: string;
    schema: Record<string, unknown>;
    headers: Record<string, Header>;
  }
>;

/** One header of a response, as OpenAPI writes it. */
interface Header {
  required: boolean;
  schema: unknown;
}

/**
 * Makes the headers of the response of an exception: one for each member of
 * the `headers` validator of its class.
 *
 * @throws When a name is not in lower case, or is `content-type`, which
 * the problem sets.
 */
const headersOf = (
  exception: ExceptionSpec,
  models: Models,
): Record<string, Header> => {
  if (exception.headers === undefined) {
    return {};
  }
  const schema = models.members(exception.headers, "output");
  const properties = record(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  const headers: Record<string, Header> = {};
  for (const [name, property] of Object.entries(properties)) {
    if (name !== name.toLowerCase() || name === "content-type") {
      throw new Error(
        `the exception "${exception.code}" cannot have the header \`${name}\` — a header is named in lower case, and is not \`content-type\``,
      );
    }
    headers[name] = { required: required.includes(name), schema: property };
  }
  return headers;
};

/**
 * The name of the component of an exception: the code in Pascal case, then
 * `Problem`. `user_not_found` becomes `UserNotFoundProblem`.
 */
export const componentOf = (code: string): string =>
  `${code
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== "")
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join("")}Problem`;

/**
 * Makes the schema of the problem of an exception: the members that RFC 9457
 * defines, `code`, and each extension. The status and the code are
 * constants, and so is a type other than `about:blank`.
 *
 * @throws When the class breaks a rule of `apiary.exception`.
 */
const problemSchema = (
  exception: ExceptionSpec,
  models: Models,
): Record<string, unknown> => {
  if (exception.code === "") {
    throw new Error("the code of an error is a string that is not empty");
  }
  if (
    !Number.isInteger(exception.status) ||
    exception.status < 400 ||
    exception.status > 599
  ) {
    throw new Error(
      `the exception "${exception.code}" has the status ${exception.status}, which is not from 400 to 599`,
    );
  }
  const extensions =
    exception.extensions === undefined
      ? {}
      : models.members(exception.extensions, "output");
  const added = record(extensions.properties) ? extensions.properties : {};
  const taken = RESERVED.filter((member) => member in added);
  if (taken.length > 0) {
    throw new Error(
      `the extensions of the exception "${exception.code}" cannot have the ${taken.length === 1 ? "member" : "members"} ${taken.map((member) => `\`${member}\``).join(", ")}`,
    );
  }
  return {
    type: "object",
    properties: {
      type: { type: "string", format: "uri-reference", const: exception.type },
      title: { type: "string" },
      status: { type: "integer", const: exception.status },
      detail: { type: "string" },
      instance: { type: "string", format: "uri-reference" },
      code: { type: "string", const: exception.code },
      ...added,
    },
    required: [
      "type",
      "title",
      "status",
      "code",
      ...(Array.isArray(extensions.required) ? extensions.required : []),
    ],
  };
};

/**
 * Checks the class of an exception against the rules of `apiary.exception`: its
 * code, its status, the names of its extensions, and the names of its
 * headers.
 *
 * @throws When the class breaks a rule.
 */
export const checkException = (exception: ExceptionSpec): void => {
  const models = new Models();
  problemSchema(exception, models);
  headersOf(exception, models);
};

/**
 * Makes the exception responses of an endpoint: one for each status of the
 * exceptions that it may answer with, and the 500 of every endpoint. The body
 * of each is a problem details object, with the headers that the class of
 * the exception declares. A status with several exceptions lists them under
 * `oneOf`. Each schema goes to `problems`, and the response
 * refers to it.
 *
 * @throws When a member of `withExceptions` is no class of an exception, when a
 * class breaks a rule, or when two classes of the build share a code.
 */
const exceptionResponses = (
  endpoint: Identified,
  problems: Problems,
  models: Models,
): Record<string, unknown> => {
  const { definition } = endpoint;
  for (const exception of definition.exceptions) {
    if (!isExceptionClass(exception)) {
      throw new Error(
        "`withExceptions` takes the classes that `apiary.exception` makes, such as `withExceptions(NotFoundException)`",
      );
    }
  }
  const exceptions = [...exceptionsOf(definition)];
  if (!exceptions.some(({ code }) => code === InternalException.code)) {
    exceptions.push(InternalException);
  }

  const byStatus = new Map<number, ExceptionSpec[]>();
  for (const exception of exceptions) {
    if (exception.status === definition.status) {
      throw new Error(
        `the exception "${exception.code}" has the status ${exception.status}, which is the success status of the endpoint`,
      );
    }
    const name = componentOf(exception.code);
    const schema = problemSchema(exception, models);
    const headers = headersOf(exception, models);
    const known = problems.get(name);
    if (
      known !== undefined &&
      (known.title !== exception.title ||
        JSON.stringify(known.schema) !== JSON.stringify(schema) ||
        JSON.stringify(known.headers) !== JSON.stringify(headers))
    ) {
      throw new Error(
        `the exception "${exception.code}" differs from another exception of the API that becomes the component \`${name}\` — an exception has one definition`,
      );
    }
    problems.set(name, { title: exception.title, schema, headers });
    byStatus.set(exception.status, [
      ...(byStatus.get(exception.status) ?? []),
      exception,
    ]);
  }

  const responses: Record<string, unknown> = {};
  for (const [status, group] of [...byStatus].sort(([a], [b]) => a - b)) {
    const refs = group.map(({ code }) => ({
      $ref: `${COMPONENTS}${componentOf(code)}`,
    }));
    // A header is required when every exception of the status requires it.
    const headers: Record<string, Header> = {};
    for (const exception of group) {
      const own = problems.get(componentOf(exception.code))?.headers ?? {};
      for (const [name, header] of Object.entries(own)) {
        headers[name] = { ...header, required: false };
      }
    }
    for (const name of Object.keys(headers)) {
      const every = group.every(
        (exception) =>
          problems.get(componentOf(exception.code))?.headers[name]?.required ===
          true,
      );
      headers[name] = { ...headers[name]!, required: every };
    }
    responses[status] = {
      description: group.length === 1 ? group[0]?.title : describe(status),
      ...(Object.keys(headers).length > 0 && { headers }),
      content: {
        [PROBLEM_TYPE]: {
          schema: refs.length === 1 ? refs[0] : { oneOf: refs },
        },
      },
    };
  }
  return responses;
};

/** The media type of a form that can hold a file. */
const MULTIPART = "multipart/form-data";

/** The media type of a form of text fields. */
const URLENCODED = "application/x-www-form-urlencoded";

/** Whether a schema has a file in it, at any depth: a string of binary format. */
const binary = (node: unknown): boolean => {
  if (Array.isArray(node)) {
    return node.some(binary);
  }
  if (!record(node)) {
    return false;
  }
  return (
    (node.type === "string" && node.format === "binary") ||
    Object.values(node).some(binary)
  );
};

/**
 * Makes the request body of an endpoint that takes a form. The content is
 * `multipart/form-data`, and `application/x-www-form-urlencoded` too when
 * no field of the form is a file. A model that the form reaches is read
 * for a file too.
 */
const formBody = (validator: z.ZodObject, models: Models): Schema => {
  const schema = models.schema(validator, "input");
  let files = binary(models.members(validator, "input"));
  const seen = new Set<string>();
  const reach = (node: unknown): void => {
    references(node, (ref) => {
      const name = ref.startsWith(COMPONENTS)
        ? ref.slice(COMPONENTS.length)
        : undefined;
      if (name === undefined || seen.has(name)) {
        return;
      }
      seen.add(name);
      const model = models.components().get(name);
      files ||= binary(model);
      reach(model);
    });
  };
  reach(schema);
  return {
    required: true,
    content: {
      [MULTIPART]: { schema },
      ...(!files && { [URLENCODED]: { schema } }),
    },
  };
};

/**
 * Makes the operation of an endpoint. The operation has the id, the tags,
 * the parameters of `path`, `query`, and `headers`, the request body, which
 * is JSON for a `body` and a form for a `form`, the success response, each exception response, and the security requirement. The
 * `spec` of the endpoint merges over it, less `operationId`.
 */
const operation = (
  endpoint: Identified,
  security: string | undefined,
  problems: Problems,
  models: Models,
): Record<string, unknown> => {
  const { id, definition } = endpoint;
  const { input, output, status, scopes, tags, spec } = definition;

  const inferred: Record<string, unknown> = { operationId: id };
  if (tags.length > 0) {
    inferred.tags = [...tags];
  }

  const params = [
    ...(input.path ? parameters(input.path, "path", models) : []),
    ...(input.query ? parameters(input.query, "query", models) : []),
    ...(input.headers ? parameters(input.headers, "header", models) : []),
  ];
  if (params.length > 0) {
    inferred.parameters = params;
  }

  if (input.body && input.form) {
    throw new Error(
      "the endpoint has a `body` and a `form` — a request has one body, so an endpoint takes one of the two",
    );
  }
  if (input.form) {
    if (definition.method === "GET" || definition.method === "DELETE") {
      throw new Error(
        `a ${definition.method} has no body, so the endpoint cannot take a \`form\``,
      );
    }
    inferred.requestBody = formBody(input.form, models);
  } else if (input.body) {
    inferred.requestBody = {
      required: !input.body.safeParse(undefined).success,
      content: {
        "application/json": { schema: models.schema(input.body, "input") },
      },
    };
  }

  inferred.responses = {
    [status]: response(status, output, models),
    ...exceptionResponses(endpoint, problems, models),
  };

  if (requiresCaller(definition) && security !== undefined) {
    inferred.security = [{ [security]: [...scopes] }];
  }

  const extension: Record<string, unknown> = { ...spec };
  delete extension.operationId;
  return merge(inferred, extension) as Record<string, unknown>;
};

/** The paths of a build, and the problems that its endpoints answer with. */
interface Assembled {
  paths: Record<string, Record<string, unknown>>;
  problems: Problems;
}

/**
 * Makes the operation of each endpoint.
 *
 * @throws InvalidSourceError with one issue for each endpoint that fails.
 */
const assemble = (
  endpoints: Identified[],
  config: KitConfig,
  root: string,
  models: Models,
): Assembled => {
  const paths: Record<string, Record<string, unknown>> = {};
  const issues: string[] = [];
  const problems: Problems = new Map();

  for (const endpoint of endpoints) {
    const { route, method } = endpoint.definition;
    try {
      const item = (paths[route] ??= {});
      item[method.toLowerCase()] = operation(
        endpoint,
        config.security,
        problems,
        models,
      );
    } catch (error) {
      issues.push(
        `${whereOf(endpoint, root)}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (issues.length > 0) {
    throw new InvalidSourceError(issues);
  }
  return { paths, problems };
};

/**
 * Derives the OpenAPI document of a build. The document has one path item
 * for each route and one operation for each endpoint. `components.schemas`
 * has one schema for each exception that an endpoint may answer with, and
 * one for each model: a validator with a name, such as
 * `z.object({ … }).meta({ id: "User" })`. A request body, a response, or a
 * parameter that uses a model refers to its schema. `info` defaults to the
 * identity of the project. The `openapi` of the config merges over the whole
 * document.
 *
 * @param endpoints - The validated endpoints, in id order.
 * @param config - The config.
 * @param identity - The name and the version of the project.
 * @param root - The absolute project root. Issues name files relative to it.
 * @throws InvalidSourceError when a validator has no JSON Schema form, when
 * an exception of an endpoint breaks a rule, or when two models, or a model
 * and an exception, take one name.
 */
export const derive = (
  endpoints: Identified[],
  config: KitConfig,
  identity: { name?: string; version?: string },
  root: string,
): Record<string, unknown> => {
  const models = new Models();
  let assembled = assemble(endpoints, config, root, models);
  const schemas = new Map<string, Record<string, unknown>>();
  try {
    // The names are known only when every validator is converted. When a
    // request model takes a name of its own, the references change.
    if (models.settle()) {
      assembled = assemble(endpoints, config, root, models);
    }
    for (const [name, schema] of models.components()) {
      schemas.set(name, schema);
    }
    for (const [name, { schema }] of assembled.problems) {
      if (schemas.has(name)) {
        throw new Error(
          `the model "${name}" has the name of the component of an exception — give the validator another id`,
        );
      }
      schemas.set(name, schema);
    }
  } catch (error) {
    if (error instanceof InvalidSourceError) {
      throw error;
    }
    throw new InvalidSourceError([
      error instanceof Error ? error.message : String(error),
    ]);
  }

  const document: Record<string, unknown> = {
    openapi: OPENAPI_VERSION,
    info: {
      title: identity.name ?? "API",
      version: identity.version ?? "0.0.0",
    },
    paths: assembled.paths,
    ...(schemas.size > 0 && {
      components: {
        schemas: Object.fromEntries(
          [...schemas].sort(([a], [b]) => a.localeCompare(b)),
        ),
      },
    }),
  };
  return merge(document, config.openapi ?? {}) as Record<string, unknown>;
};
