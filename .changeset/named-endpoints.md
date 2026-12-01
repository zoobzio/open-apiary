---
"@open-apiary/kit": patch
---

A file under `endpoints/` can export several endpoints. The build takes the
default export and each named export that is an endpoint, and writes one
route module for each, so the endpoints that share a validator can share a
file. An export that is no endpoint is left alone. The build still fails
for a file that exports no endpoint, and for a default export that is not
one. The endpoints of one file load together: the bundler writes the file
once, as a chunk that their route modules import.
