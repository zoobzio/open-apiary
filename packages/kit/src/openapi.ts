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

/** The JSON Schema of a validator, with the `$schema` member removed. */
const schemaOf = (
  validator: z.ZodType,
  io: "input" | "output",
): Record<string, unknown> => {
  const schema: Record<string, unknown> = zod.toJSONSchema(validator, { io });
  delete schema.$schema;
  return schema;
};

/**
 * Makes the parameters of one part. The part is a validator of an object.
 * Each property is one parameter. A path parameter is always required. Any
 * other parameter is required when the object requires it.
 */
const parameters = (
  validator: z.ZodObject,
  location: Location,
): Record<string, unknown>[] => {
  const schema = schemaOf(validator, "input");
  const properties = record(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  return Object.entries(properties).map(([name, property]) => ({
    name,
    in: location,
    required: location === "path" || required.includes(name),
    schema: property,
  }));
};

/** The description of a response: the reason phrase, or the status. */
const describe = (status: number): string =>
  REASONS[status] ?? `Response ${status}`;

/** Makes a response with a JSON body, or with no body for 204. */
const response = (
  status: number,
  validator: z.ZodType,
): Record<string, unknown> => {
  if (status === 204) {
    return { description: describe(status) };
  }
  return {
    description: describe(status),
    content: { "application/json": { schema: schemaOf(validator, "output") } },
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
const headersOf = (exception: ExceptionSpec): Record<string, Header> => {
  if (exception.headers === undefined) {
    return {};
  }
  const schema = schemaOf(exception.headers, "output");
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
const problemSchema = (exception: ExceptionSpec): Record<string, unknown> => {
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
      : schemaOf(exception.extensions, "output");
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
  problemSchema(exception);
  headersOf(exception);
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
    const schema = problemSchema(exception);
    const headers = headersOf(exception);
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
      $ref: `#/components/schemas/${componentOf(code)}`,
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

/**
 * Makes the operation of an endpoint. The operation has the id, the tags,
 * the parameters of `path`, `query`, and `headers`, the request body, the
 * success response, each exception response, and the security requirement. The
 * `spec` of the endpoint merges over it, less `operationId`.
 */
const operation = (
  endpoint: Identified,
  security: string | undefined,
  problems: Problems,
): Record<string, unknown> => {
  const { id, definition } = endpoint;
  const { input, output, status, scopes, tags, spec } = definition;

  const inferred: Record<string, unknown> = { operationId: id };
  if (tags.length > 0) {
    inferred.tags = [...tags];
  }

  const params = [
    ...(input.path ? parameters(input.path, "path") : []),
    ...(input.query ? parameters(input.query, "query") : []),
    ...(input.headers ? parameters(input.headers, "header") : []),
  ];
  if (params.length > 0) {
    inferred.parameters = params;
  }

  if (input.body) {
    inferred.requestBody = {
      required: !input.body.safeParse(undefined).success,
      content: {
        "application/json": { schema: schemaOf(input.body, "input") },
      },
    };
  }

  inferred.responses = {
    [status]: response(status, output),
    ...exceptionResponses(endpoint, problems),
  };

  if (requiresCaller(definition) && security !== undefined) {
    inferred.security = [{ [security]: [...scopes] }];
  }

  const extension: Record<string, unknown> = { ...spec };
  delete extension.operationId;
  return merge(inferred, extension) as Record<string, unknown>;
};

/**
 * Derives the OpenAPI document of a build. The document has one path item
 * for each route and one operation for each endpoint, and one schema under
 * `components.schemas` for each exception that an endpoint may answer with.
 * `info` defaults to the identity of the project. The `openapi` of the
 * config merges over the whole document.
 *
 * @param endpoints - The validated endpoints, in id order.
 * @param config - The config.
 * @param identity - The name and the version of the project.
 * @param root - The absolute project root. Issues name files relative to it.
 * @throws InvalidSourceError when a validator has no JSON Schema form, or
 * when an exception of an endpoint breaks a rule.
 */
export const derive = (
  endpoints: Identified[],
  config: KitConfig,
  identity: { name?: string; version?: string },
  root: string,
): Record<string, unknown> => {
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

  const document: Record<string, unknown> = {
    openapi: OPENAPI_VERSION,
    info: {
      title: identity.name ?? "API",
      version: identity.version ?? "0.0.0",
    },
    paths,
    ...(problems.size > 0 && {
      components: {
        schemas: Object.fromEntries(
          [...problems]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, { schema }]) => [name, schema]),
        ),
      },
    }),
  };
  return merge(document, config.openapi ?? {}) as Record<string, unknown>;
};
