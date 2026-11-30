import type { KitConfig } from "./types";

import { existsSync } from "node:fs";

import { createJiti } from "jiti";

import { MalformedConfigError, MissingConfigError } from "./error";
import { record } from "./util";

/**
 * Loads a config file through jiti and returns its default export. The file
 * can be TypeScript or JavaScript. {@link validateConfig} checks its members. An error that the file throws while it runs reaches the caller.
 *
 * @param path - The absolute path to the config file.
 * @throws MissingConfigError when no file exists at `path`.
 * @throws MalformedConfigError when the default export is not a config.
 */
export const loadConfig = async (path: string): Promise<KitConfig> => {
  if (!existsSync(path)) {
    throw new MissingConfigError(path);
  }
  const jiti = createJiti(import.meta.url, { moduleCache: false });
  const config = await jiti.import<unknown>(path, { default: true });
  if (!record(config)) {
    throw new MalformedConfigError(path);
  }
  return config;
};
