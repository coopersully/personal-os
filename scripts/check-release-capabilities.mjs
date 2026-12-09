#!/usr/bin/env node
// Fails when the API at the given origin does not serve every capability this checkout's app
// requires. Run it before shipping a TestFlight or desktop build against a live server:
//   node scripts/check-release-capabilities.mjs https://nohmi-api.coopersully.me
import { readFile } from "node:fs/promises";

export async function missingCapabilities(origin, fetchImpl = fetch) {
  const required = JSON.parse(
    await readFile(new URL("../packages/domain/src/released-capabilities.json", import.meta.url)),
  ).keys;
  const response = await fetchImpl(new URL("/v1/capabilities", origin));
  if (response.status === 404) return { release: null, missing: required };
  if (!response.ok) throw new Error(`Capabilities read failed with HTTP ${response.status}.`);
  const body = await response.json();
  const served = new Set(Array.isArray(body?.features) ? body.features : []);
  return {
    release: body?.release?.sha ?? null,
    missing: required.filter((key) => !served.has(key)),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const origin = process.argv[2];
  if (!origin) {
    process.stderr.write("Usage: check-release-capabilities.mjs <api origin>\n");
    process.exit(2);
  }
  const { release, missing } = await missingCapabilities(origin);
  if (missing.length) {
    process.stderr.write(
      `Release ${release ?? "(no capabilities read)"} is missing: ${missing.join(", ")}\n`,
    );
    process.exit(1);
  }
  process.stdout.write(`Release ${release ?? "(unstamped)"} serves every required capability.\n`);
}
