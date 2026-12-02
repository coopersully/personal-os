import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkDomainImports } from "./check-domain-imports.mjs";

test("domain sources use resolved production modules and reviewed libraries", (t) => {
  const root = mkdtempSync(join(tmpdir(), "domain-imports-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, content) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  write(
    "packages/domain/tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        module: "NodeNext",
        paths: { "@internal/*": ["./src/*"], "@server/*": ["../../apps/api/src/*"] },
      },
      include: ["src"],
    }),
  );
  write(
    "node_modules/zod/package.json",
    JSON.stringify({ name: "zod", version: "1.0.0", types: "index.d.ts" }),
  );
  write("node_modules/zod/index.d.ts", "export type Rule = string;");
  write("apps/api/src/service.ts", "export const api = 1;");
  write("packages/domain/src/local.ts", "export type Local = string;");
  write("packages/domain/src/local.test.ts", 'import "@server/service";');
  write(
    "packages/domain/src/valid.ts",
    [
      'export type { Local } from "./local.js";',
      'type T = import("@internal/local").Local;',
      'import type { Rule } from "zod";',
      '// import "node:fs";',
    ].join("\n"),
  );
  assert.deepEqual(checkDomainImports(root), []);
  const forbidden = [
    ['import type { Database } from "@personal-os/database";', "@personal-os/database"],
    ['export * from "../../../apps/api/src/service.js";', "../../../apps/api/src/service.js"],
    ['type T = import("@server/service").Service;', "@server/service"],
    ['import("node:fs");', "node:fs"],
    ['require("@personal-os/connectors");', "@personal-os/connectors"],
    ['import adapter = require("react");', "react"],
    ['import "./local.test.js";', "./local.test.js"],
    ["import(dynamicPath);", "computed module specifier"],
  ];
  write("packages/domain/src/invalid.ts", forbidden.map(([code]) => code).join("\n"));
  const errors = checkDomainImports(root);
  assert.equal(errors.length, forbidden.length);
  for (const [index, [, spec]] of forbidden.entries()) {
    assert.ok(errors[index].includes(`invalid.ts:${index + 1}:`), errors[index]);
    assert.ok(errors[index].includes(spec), errors[index]);
  }
});
