import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkImports } from "./check-import-boundaries.mjs";

test("domain sources use resolved production modules and reviewed libraries", (t) => {
  const root = mkdtempSync(join(tmpdir(), "domain-imports-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, content) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  write("packages/domain/package.json", '{"name":"@personal-os/domain"}');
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
  assert.deepEqual(checkImports(root, "packages/domain"), []);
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
  const errors = checkImports(root, "packages/domain");
  assert.equal(errors.length, forbidden.length);
  for (const [index, [, spec]] of forbidden.entries()) {
    assert.ok(errors[index].includes(`invalid.ts:${index + 1}:`), errors[index]);
    assert.ok(errors[index].includes(spec), errors[index]);
  }
});

test("client surfaces use public exports and the Expo host's declared bridge", (t) => {
  const root = mkdtempSync(join(tmpdir(), "surface-imports-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, content) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  const dependencies = {
    "@personal-os/api-client": "workspace:*",
    "@personal-os/web": "workspace:*",
  };
  const exports = {
    "./expo-host": { types: "./types/host.d.ts", default: "./src/host.tsx" },
    "./dashboard-ui": "./src/dashboard.ts",
    "./message-markdown": "./src/markdown.ts",
  };
  mkdirSync(join(root, "node_modules/@personal-os"), { recursive: true });
  for (const dir of [
    "apps/web",
    "apps/mobile",
    "apps/mcp",
    "packages/api-client",
    "packages/database",
  ]) {
    const pkg = dir.split("/")[1];
    write(
      `${dir}/package.json`,
      JSON.stringify({
        name: `@personal-os/${pkg}`,
        version: "1.0.0",
        dependencies,
        exports: pkg === "web" ? exports : { ".": "./src/index.ts" },
      }),
    );
    write(`${dir}/src/index.ts`, "export const x = 1;");
    write(
      `${dir}/tsconfig.json`,
      JSON.stringify({
        compilerOptions: {
          module: "ESNext",
          moduleResolution: "Bundler",
          paths: { "@private": ["../../packages/api-client/src/private.ts"] },
        },
      }),
    );
    symlinkSync(join(root, dir), join(root, "node_modules/@personal-os", pkg), "dir");
  }
  write("apps/web/types/host.d.ts", "export declare const host: string;");
  write("apps/web/src/host.tsx", "export const host = 'web';");
  write("apps/web/src/dashboard.ts", "export {};");
  write("apps/web/src/markdown.ts", "export {};");
  write("packages/api-client/src/private.ts", "export const internal = true;");
  const bridgeImports = Object.keys(exports)
    .map((key) => `import "@personal-os/web/${key.slice(2)}";`)
    .join("\n");
  write("apps/mobile/src/bridge.web.ts", bridgeImports);
  for (const dir of ["apps/web", "apps/mobile", "apps/mcp"]) {
    write(`${dir}/src/client.ts`, 'import "@personal-os/api-client"; fetch("/static/logo.png");');
    assert.deepEqual(checkImports(root, dir), []);
    const forbidden = [
      'import "@personal-os/api-client/src/private";',
      'export * from "../../../packages/api-client/src/private";',
      'type X = import("@private").X;',
      'import "@personal-os/database";',
      'fetch(new URL("/v1/mail", origin));',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: fixture source for the import checker
      "fetch(`${origin}/v1/accounts/${id}`);",
      ...(dir === "apps/mobile"
        ? ['import "@personal-os/web/src/host";']
        : ['import "@personal-os/web/expo-host";']),
    ];
    write(`${dir}/src/invalid.ts`, forbidden.join("\n"));
    const errors = checkImports(root, dir);
    assert.deepEqual(
      errors.map((line) => line.split(":").slice(0, 2).join(":")),
      forbidden.map((_, i) => `${dir}/src/invalid.ts:${i + 1}`),
    );
  }
  write("apps/web/types/host.d.ts", 'export * from "@personal-os/database";');
  assert.ok(
    checkImports(root, "apps/web").some((line) =>
      line.includes("types/host.d.ts:1: @personal-os/database"),
    ),
  );

  write("apps/mcp/tsconfig.json", JSON.stringify({ compilerOptions: { module: "NodeNext" } }));
  write("apps/mcp/src/invalid.ts", "");
  write(
    "packages/api-client/package.json",
    JSON.stringify({
      name: "@personal-os/api-client",
      version: "1.0.0",
      exports: {
        ".": "./src/index.ts",
        "./esm": { import: "./src/index.ts" },
        "./cjs": { require: "./src/index.ts" },
      },
    }),
  );
  write("apps/mcp/src/client.mts", 'import "@personal-os/api-client/esm";');
  write("apps/mcp/src/client.cts", 'import client = require("@personal-os/api-client/cjs");');
  assert.deepEqual(checkImports(root, "apps/mcp"), []);
  write("apps/mcp/src/client.cts", 'import client = require("@personal-os/api-client/esm");');
  assert.match(
    checkImports(root, "apps/mcp").join("\n"),
    /client\.cts:1: @personal-os\/api-client\/esm/,
  );
});

test("each renderer reads only its own generated design-token output", (t) => {
  const root = mkdtempSync(join(tmpdir(), "token-imports-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, content) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  mkdirSync(join(root, "node_modules/@personal-os"), { recursive: true });
  write(
    "packages/design-tokens/package.json",
    JSON.stringify({
      name: "@personal-os/design-tokens",
      version: "1.0.0",
      exports: {
        "./native": "./src/native.ts",
        "./web": "./src/web.ts",
        "./web.css": "./src/web.css",
      },
    }),
  );
  write("packages/design-tokens/src/native.ts", "export const native = 1;");
  write("packages/design-tokens/src/web.ts", "export const web = 1;");
  write("packages/design-tokens/src/web.css", ":root {}");
  symlinkSync(
    join(root, "packages/design-tokens"),
    join(root, "node_modules/@personal-os/design-tokens"),
    "dir",
  );
  for (const dir of ["apps/web", "apps/mobile"]) {
    write(
      `${dir}/package.json`,
      JSON.stringify({
        name: `@personal-os/${dir.split("/")[1]}`,
        version: "1.0.0",
        dependencies: { "@personal-os/design-tokens": "workspace:*" },
      }),
    );
    write(
      `${dir}/tsconfig.json`,
      JSON.stringify({ compilerOptions: { module: "ESNext", moduleResolution: "Bundler" } }),
    );
  }
  write("apps/web/src/tokens.ts", 'import "@personal-os/design-tokens/web";');
  write("apps/mobile/src/tokens.ts", 'import "@personal-os/design-tokens/native";');
  assert.deepEqual(checkImports(root, "apps/web"), []);
  assert.deepEqual(checkImports(root, "apps/mobile"), []);

  write("apps/web/src/invalid.ts", 'import "@personal-os/design-tokens/native";');
  write(
    "apps/mobile/src/invalid.ts",
    'import "@personal-os/design-tokens/web";\nimport "@personal-os/design-tokens/web.css";',
  );
  assert.match(
    checkImports(root, "apps/web").join("\n"),
    /invalid\.ts:1: @personal-os\/design-tokens\/native .*Only apps\/mobile may read/,
  );
  const mobile = checkImports(root, "apps/mobile");
  assert.equal(mobile.length, 2);
  assert.match(mobile[0], /invalid\.ts:1: @personal-os\/design-tokens\/web .*Only apps\/web/);
  assert.match(mobile[1], /invalid\.ts:2: @personal-os\/design-tokens\/web\.css /);
});
