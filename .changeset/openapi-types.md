---
"@open-apiary/kit": patch
---

A build writes `openapi.d.ts` beside `openapi.json`: the types of the
document, which `openapi-typescript` makes. A client of the package has
them with the document, and generates nothing:

```ts
import type { paths } from "@acme/api/openapi";
import createClient from "openapi-fetch";

const client = createClient<paths>({ baseUrl: "/api" });
```

The package must export the file. The build fails, with the entry to set,
until the `exports` of `package.json` have it:

```json
{
  "exports": {
    "./openapi": { "types": "./.dist/openapi.d.ts" }
  }
}
```

`declaration(document)` is the function that makes the types, for a
consumer that derives a document without a build. The kit now has
`typescript` as a peer dependency, version 5 or later.
