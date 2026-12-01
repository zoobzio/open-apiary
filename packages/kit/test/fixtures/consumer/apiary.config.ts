import type { KitConfig } from "../../../src/types";

/**
 * The build of the consumer: a source of its own over one preset. The
 * source replaces `GET /health` of the preset, and its provider takes the
 * contract that the preset fills.
 */
export default {
  presets: ["@fixture/preset"],
} satisfies KitConfig;
