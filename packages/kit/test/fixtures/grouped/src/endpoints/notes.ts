import { apiary } from "@open-apiary/schema";
import { z } from "zod";

/** A validator that the endpoints share. It is an export, and no endpoint. */
export const Note = z.object({ id: z.string(), text: z.string() });

/** The default export of the file. */
export default apiary
  .GET("/notes", {}, z.array(Note))
  .handle(() => [{ id: "1", text: "first" }]);

/** A named export beside it. */
export const getNote = apiary
  .GET("/notes/{id}", { path: z.object({ id: z.string() }) }, Note)
  .handle((_ctx, input) => ({ id: input.path.id, text: "first" }));

/** A second named export. */
export const createNote = apiary
  .POST("/notes", { body: Note.pick({ text: true }) }, Note)
  .handle((_ctx, input) => ({ id: "2", text: input.body.text }));

/** A second name of an endpoint. The build takes the endpoint once. */
export { createNote as addNote };
