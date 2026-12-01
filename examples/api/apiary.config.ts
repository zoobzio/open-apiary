import { defineConfig } from "@open-apiary/kit";

/**
 * The build of the API. The config names no file: the build takes the
 * endpoints, the providers, the contracts, and the types from the layout of
 * `src/`, and writes them to `.dist/` with the manifest and the OpenAPI
 * document. The scopes of an endpoint bind to the `bearer` scheme, and the
 * build fails for an endpoint that asks for a scope outside `scopes`.
 *
 * The preset is a layer under the source. It adds its endpoint, `GET /time`,
 * and its `ClockContract` with the class that fills it, so
 * `src/endpoints/health.ts` resolves the clock with no class of this
 * package.
 */
export default defineConfig({
  presets: ["@open-apiary/example-preset"],
  security: "bearer",
  scopes: ["users:read", "users:write", "audit:read"],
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
