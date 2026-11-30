import { z } from "zod";

import { defineError } from "../src/error";

/* The output validator that the endpoints of the tests answer with. */
export const User = z.object({ id: z.string(), name: z.string() });

/* The path validator of a route with one `id` parameter. */
export const Id = z.object({ id: z.string() });

/* The error that the endpoints of the tests declare. */
export class NotFound extends defineError("not_found", 404) {}
