import { defineConfig } from "@open-apiary/kit";

/**
 * The build of the API. The kit imports every module under `src/`, takes
 * the endpoints, and writes one module for each route, the manifest, and the
 * OpenAPI document to `.dist/`. It writes the contracts of the services as
 * `contracts.mjs`, for the server to register a class under each. The scopes of an endpoint bind to the
 * `bearer` scheme.
 */
export default defineConfig({
  source: "./src",
  outDir: ".dist",
  contracts: "./src/contracts.ts",
  security: "bearer",
  openapi: {
    info: {
      title: "Example API",
      description: "A small user directory over open-apiary.",
    },
    servers: [{ url: "/api" }],
    components: {
      securitySchemes: {
        bearer: { type: "http", scheme: "bearer" },
      },
    },
  },
});
