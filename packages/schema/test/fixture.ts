import { z } from "zod";

import { defineException } from "../src/exception";

/* The output validator that the endpoints of the tests answer with. */
export const User = z.object({ id: z.string(), name: z.string() });

/* The path validator of a route with one `id` parameter. */
export const Id = z.object({ id: z.string() });

/* The exception that the endpoints of the tests declare. */
export class NotFound extends defineException("not_found", 404) {}
