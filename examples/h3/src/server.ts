import { createServer } from "node:http";

import bundle from "@open-apiary/example-api";
import { toNodeListener } from "h3";

import { BASE, makeApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);

createServer(toNodeListener(makeApp())).listen(port, () => {
  const origin = `http://localhost:${port}`;
  console.log(`The example API listens on ${origin}${BASE}\n`);
  for (const { method, route } of Object.values(bundle.endpoints)) {
    console.log(`  ${method.padEnd(6)} ${BASE}${route}`);
  }
  console.log(`\n  docs   ${origin}${BASE}/docs`);
  console.log(`  spec   ${origin}${BASE}/openapi.json`);
});
