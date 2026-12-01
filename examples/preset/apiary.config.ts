import { defineConfig } from "@open-apiary/kit";

/**
 * The build of the preset. It is an API package as any other: an API that
 * lists it under `presets` gets its endpoint, its contract, its provider,
 * and its types. The config names no file: the build takes them from the
 * layout of `src/`.
 */
export default defineConfig({
  openapi: {
    info: {
      title: "Example preset",
      description: "The time of the server, as a preset for other APIs.",
    },
  },
});
