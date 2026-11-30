import { defineConfig } from "@open-apiary/kit";

/**
 * The build of the API. The kit imports every module under `src/`, takes
 * the endpoints, and writes one module for each route, the manifest, and the
 * OpenAPI document to `.dist/`. It writes the contracts of the services as
 * `contracts.mjs`, for the server to register a class under each. The
 * scopes of an endpoint bind to the `bearer` scheme.
 *
 * The preset adds its endpoint, `GET /time`, to the API. Its `Clock`
 * contract joins the contracts of the output, and the class that it ships
 * for it travels in the bundle, so `src/health.ts` resolves the clock with
 * no class of this package.
 */
export default defineConfig({
  source: "./src",
  presets: ["@open-apiary/example-preset"],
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
