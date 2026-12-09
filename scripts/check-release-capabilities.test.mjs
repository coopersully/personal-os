import assert from "node:assert/strict";
import { test } from "node:test";
import { missingCapabilities } from "./check-release-capabilities.mjs";

const reply = (status, body) => async () => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

test("a server without the read is missing every required key", async () => {
  const result = await missingCapabilities("https://api.example.test", reply(404));
  assert.equal(result.release, null);
  assert.ok(result.missing.includes("finance.glance"));
});

test("names only the keys a live server lacks", async () => {
  const result = await missingCapabilities(
    "https://api.example.test",
    reply(200, { release: { sha: "a".repeat(40) }, features: ["finance.glance"] }),
  );
  assert.equal(result.release, "a".repeat(40));
  assert.ok(!result.missing.includes("finance.glance"));
  assert.ok(result.missing.includes("finance.rollover"));
});

test("reports any other failure", async () => {
  await assert.rejects(missingCapabilities("https://api.example.test", reply(503)), /HTTP 503/);
});
