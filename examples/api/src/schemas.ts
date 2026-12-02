import { z } from "zod";

/**
 * A user of the directory. The `id` of the metadata names the model: the
 * OpenAPI document has it once, under `components.schemas`, and each
 * endpoint that answers with a user refers to it.
 */
export const User = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
    email: z.email(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "User" });

export type User = z.output<typeof User>;

/** What a request sends to make a user. */
export const NewUser = User.pick({ name: true, email: true }).meta({
  id: "NewUser",
});
