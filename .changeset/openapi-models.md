---
"@open-apiary/kit": patch
---

A validator with a name is a model of the OpenAPI document. The name is the
`id` of its zod metadata:

```ts
export const User = z
  .object({ id: z.uuid(), name: z.string() })
  .meta({ id: "User" });
```

The document has the schema once, under `components.schemas`, and every
request body, response, and parameter that uses the validator refers to it.
Before, such a validator left a `$defs` member inside the operation, and a
reference to it that no reader of the document could follow.

When a request and a response read one model differently, the response
keeps the name and the request takes the name with `Input` after it. The
build fails when two validators share an id, when a model has the name of
the component of an exception, and when a validator that refers to itself
has no name.

The `description` and the `deprecated` of a member of `path`, `query`, or
`headers` are now those of the parameter in the document, where a reader of
OpenAPI looks for them. Before, they were inside the schema of the
parameter. The rest of the metadata, `examples` included, stays there.
