---
"open-apiary": patch
"@open-apiary/schema": patch
"@open-apiary/core": patch
"@open-apiary/kit": patch
"@open-apiary/testing": patch
"@open-apiary/h3": patch
"@open-apiary/nuxt": patch
---

The first pass of open-apiary: the `apiary` endpoint builder, the stateless `invoke` runtime that checks the scopes and validates the input and the output of one endpoint, the `apiary build` kit that scans a source directory and writes one module for each route, a manifest, a lazy bundle, and the OpenAPI document, the testing mocks, the h3 integration that serves one endpoint with `defineApiaryRoute` or a bundle with `createApiaryRouter`, and the Nuxt module that reads the manifest and mounts one lazy server route for each endpoint with `/openapi.json` and `/docs`.
