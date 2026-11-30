import type { KitConfig } from "../../../src/types";

/**
 * The build of the consumer: a source of its own over one preset. The
 * source replaces `GET /health` of the preset, and its services rebind the
 * contract that the preset fills.
 */
export default {
  source: "./src",
  presets: ["@fixture/preset"],
  services: "./src/services.ts",
} satisfies KitConfig;
