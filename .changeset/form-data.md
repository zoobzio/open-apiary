---
"@open-apiary/schema": patch
"@open-apiary/core": patch
"@open-apiary/kit": patch
"@open-apiary/h3": patch
---

An endpoint can take a form. It names a `form` validator in place of
`body`: an object with one member for each field.

```ts
export default apiary
  .POST(
    "/avatars",
    { form: z.object({ name: z.string(), image: z.file() }) },
    Avatar,
  )
  .handle((ctx, input) =>
    ctx.resolve(AvatarsContract).store(input.form.name, input.form.image),
  );
```

The request is a `multipart/form-data` body, or an
`application/x-www-form-urlencoded` one, and the OpenAPI document says so:
both media types, and `multipart/form-data` alone when a field is a file.
A field arrives as text, a file is a `File`, and a field whose validator is
a `z.array()` is a list even with one value. A request with any other body
is a 415, which the document lists for the endpoint.

`RawInput` has a `form` member for an integration to fill, as a `FormData`
or an object of fields. The h3 route fills it, and so the Nuxt module does.
An `Issue` of an invalid input can have `"form"` as its `in`.
