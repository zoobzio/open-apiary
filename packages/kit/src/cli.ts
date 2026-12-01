import { parseArgs } from "node:util";

import { build } from "./build";

const HELP = `Usage: apiary build [options]

Builds the API of the project. The source directory, ./src by default, has
a fixed layout:

  endpoints/   one endpoint in each file, as its default export
  providers/   one provider class in each file, as its default export
  contracts/   the contracts of the providers, as named exports
  exceptions/  the exception classes of the API, as named exports
  types/       the interfaces of the contracts

The build writes one module for each route, the manifest, the OpenAPI
document, and the contracts, the providers, the exceptions, and the types to the output
directory. apiary.config.ts is optional: it names the presets and sets the
document.

Options:
  -c, --config <file>  Config file (default: apiary.config.ts)
  -r, --root <dir>     Project root (default: current directory)
  -h, --help           Show this help`;

const main = async (argv: string[]): Promise<void> => {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      root: { type: "string", short: "r" },
      help: { type: "boolean", short: "h" },
    },
  });

  if (values.help) {
    console.log(HELP);
    return;
  }
  if (positionals.length !== 1 || positionals[0] !== "build") {
    console.error(HELP);
    process.exitCode = 1;
    return;
  }

  const output = await build({ config: values.config, root: values.root });
  console.log(
    `@open-apiary/kit: wrote ${output.files.length} files to ${output.outDir}`,
  );
};

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
