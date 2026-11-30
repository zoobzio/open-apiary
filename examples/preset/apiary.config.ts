import { defineConfig } from "@open-apiary/kit";

/**
 * The build of the preset. It is an API package as any other: an API that
 * lists it under `presets` gets its endpoint, its contract, and its service.
 * The build writes the contract as `contracts.mjs` and the set of services
 * as `services.mjs`.
 */
export default defineConfig({
  source: "./src",
  outDir: ".dist",
  contracts: "./src/contracts.ts",
  services: "./src/services.ts",
  openapi: {
    info: {
      title: "Example preset",
      description: "The time of the server, as a preset for other APIs.",
    },
  },
});
