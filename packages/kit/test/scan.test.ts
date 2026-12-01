import { join } from "node:path";
import { DEFINITION, isEndpoint } from "@open-apiary/schema";
import { describe, expect, it } from "vitest";

import { InvalidSourceError } from "../src/error";
import {
  scan,
  scanContracts,
  scanExceptions,
  scanProviders,
  walk,
} from "../src/scan";
import { ENDPOINTS, PROJECT, SOURCE, STRAYS } from "./helpers";

/** The endpoint files of the fixture project, in the order the walk lists them. */
const FILES = ["health.ts", "users/create.ts", "users/get.ts"].map((file) =>
  join(ENDPOINTS, file),
);

/** Awaits a scan and returns the `InvalidSourceError` that it rejects with. */
const rejected = async (scanned: Promise<unknown>): Promise<string[]> => {
  const error = await scanned.catch((thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(InvalidSourceError);
  return (error as InvalidSourceError).issues;
};

describe("walk", () => {
  it("lists the source files at every depth as sorted absolute paths", async () => {
    expect(await walk(ENDPOINTS)).toEqual(FILES);
  });

  it("skips declarations, other extensions, dotfiles, dot directories, and node_modules", async () => {
    const files = await walk(ENDPOINTS);
    expect(files.some((file) => file.endsWith(".d.ts"))).toBe(false);
    expect(files.some((file) => file.endsWith(".md"))).toBe(false);
    expect(files.some((file) => file.includes("/.hidden"))).toBe(false);
    expect(files.some((file) => file.includes("/.cache/"))).toBe(false);
    expect(files.some((file) => file.includes("/node_modules/"))).toBe(false);
  });

  it("skips a name that starts with an underscore, and a test file", async () => {
    const files = await walk(SOURCE);
    expect(files.some((file) => file.includes("/_"))).toBe(false);
    expect(files.some((file) => file.includes(".spec."))).toBe(false);
  });

  it("skips a dot entry and node_modules only below the directory it starts from", async () => {
    expect(await walk(join(ENDPOINTS, "node_modules"))).toEqual([
      join(ENDPOINTS, "node_modules", "trap", "index.ts"),
    ]);
  });
});

describe("scan", () => {
  it("lists every file it imported", async () => {
    const found = await scan(ENDPOINTS, PROJECT);
    expect(found.files).toEqual(FILES);
  });

  it("takes the endpoint of each file, in file order", async () => {
    const found = await scan(ENDPOINTS, PROJECT);
    expect(found.endpoints.map((endpoint) => endpoint.file)).toEqual(FILES);
    expect(
      found.endpoints.map(
        ({ definition }) => `${definition.method} ${definition.route}`,
      ),
    ).toEqual(["GET /health", "POST /users", "GET /users/{id}"]);
    for (const { definition } of found.endpoints) {
      expect(isEndpoint({ [DEFINITION]: definition })).toBe(true);
      expect(definition.handler).toBeTypeOf("function");
    }
  });

  it("rejects every file that exports no endpoint, or whose default export is not one", async () => {
    const issues = await rejected(
      scan(join(STRAYS, "src", "endpoints"), STRAYS),
    );
    expect(issues).toHaveLength(2);
    expect(issues[0]).toContain(join("src", "endpoints", "named.ts"));
    expect(issues[0]).toContain("the file exports no endpoint");
    expect(issues[1]).toContain(join("src", "endpoints", "plain.ts"));
    expect(issues[1]).toContain("the default export is not an endpoint");
  });

  it("lets an error a module throws reach the caller", async () => {
    await expect(scan(join(ENDPOINTS, "node_modules"))).rejects.toThrow(
      "the scan imported a file under node_modules",
    );
  });
});

describe("scanProviders", () => {
  it("takes the class of each file, with the key of its contract", async () => {
    expect(await scanProviders(join(SOURCE, "providers"), PROJECT)).toEqual([
      { file: join(SOURCE, "providers", "clock.ts"), key: "clock" },
    ]);
  });

  it("rejects a file whose default export names no contract, and a second class for a contract", async () => {
    const issues = await rejected(
      scanProviders(join(STRAYS, "src", "providers"), STRAYS),
    );
    expect(issues).toEqual([
      `${join("src", "providers", "bare.ts")}: the default export is not a provider — export a class with \`static readonly contract\`, or start the name of a helper with "_"`,
      `${join("src", "providers", "postman.ts")}: the contract "mailer" is also filled by ${join("src", "providers", "mailer.ts")}`,
    ]);
  });
});

describe("scanContracts", () => {
  it("lists the files and the key of each contract that they export", async () => {
    expect(await scanContracts(join(SOURCE, "contracts"), PROJECT)).toEqual({
      files: [join(SOURCE, "contracts", "clock.ts")],
      keys: ["clock"],
    });
  });

  it("rejects a name or a key that two files share, a default export, and a file with no contract", async () => {
    const at = (file: string): string => join("src", "contracts", file);
    const issues = await rejected(
      scanContracts(join(STRAYS, "src", "contracts"), STRAYS),
    );
    expect(issues).toEqual([
      `${at("second.ts")}: the contract key "mailer" is also used in ${at("first.ts")}`,
      `${at("second.ts")}: the export \`Shared\` is also in ${at("first.ts")}`,
      `${at("third.ts")}: the contract "ticker" is the default export — export it by name, since a consumer imports it by name`,
      `${at("third.ts")}: the file exports no contract — export \`apiary.contract()\` by name, or start the name of a helper with "_"`,
    ]);
  });
});

describe("scanExceptions", () => {
  it("rejects a name or a code that two files share, a class that breaks a rule, a default export, and a file with no exception", async () => {
    const at = (file: string): string => join("src", "exceptions", file);
    const issues = await rejected(
      scanExceptions(join(STRAYS, "src", "exceptions"), STRAYS),
    );
    expect(issues).toEqual([
      `${at("second.ts")}: the exception code "missing" is also used in ${at("first.ts")}`,
      `${at("second.ts")}: the exception "fine" has the status 200, which is not from 400 to 599`,
      `${at("second.ts")}: the exception "loud" cannot have the header \`Retry-After\` — a header is named in lower case, and is not \`content-type\``,
      `${at("second.ts")}: the export \`Shared\` is also in ${at("first.ts")}`,
      `${at("third.ts")}: the exception "hidden" is the default export — export it by name, since an endpoint imports it by name`,
      `${at("third.ts")}: the file exports no exception — export a class that extends \`apiary.exception()\` by name, or start the name of a helper with "_"`,
    ]);
  });
});
