import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { signedArtifact, signedRenderer } from "./signed-renderer.mjs";

const desktop = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(desktop, path), "utf8");
const base = JSON.parse(read("src-tauri/tauri.conf.json"));
const vite = JSON.parse(read("src-tauri/tauri.vite.conf.json"));

test("signed Mac releases and production web ship the Expo renderer", () => {
  const workflow = read("../../.github/workflows/release.yml");
  const script = read("macos/scripts/release.sh");
  // No override can select another renderer.
  assert.doesNotMatch(workflow, /PERSONAL_OS_TAURI_CONFIG|tauri\.vite/);
  assert.doesNotMatch(script, /PERSONAL_OS_TAURI_CONFIG|--config/);
  assert.match(script, /pnpm exec tauri build --bundles app --ci$/m);
  assert.match(script, /signed-renderer\.mjs"$/m);
  assert.match(script, /signed-renderer\.mjs" "\$image" "\$archive"/);
  assert.doesNotMatch(read("../../deploy/mac-mini/build.mjs"), /WEB_OUTPUT=vite/);
  assert.throws(() => signedRenderer({ ...base, ...vite }, "local"), /Expo renderer/);
});

test("receipts distinguish a changed config from different final package bytes", (t) => {
  const root = mkdtempSync(join(tmpdir(), "nohmi-renderer-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const artifact = join(root, "test.app.tar.gz");
  const revision = "a".repeat(40);
  const identity = signedRenderer(base, "https://api.example.test");
  assert.equal(identity.channel, "mac-signed");
  assert.equal(identity.renderer, "expo-export");
  assert.equal(identity.shell, "expo-native");
  assert.notEqual(identity.configDigest, signedRenderer(base, "local").configDigest);
  writeFileSync(artifact, "first");
  const receipt = signedArtifact(identity, revision, artifact);
  assert.equal(receipt.revision, revision);
  assert.equal(receipt.artifact, "test.app.tar.gz");
  assert.throws(() => signedArtifact(identity, "local", artifact), /revision/);
  writeFileSync(artifact, "second");
  assert.notEqual(
    receipt.artifactDigest,
    signedArtifact(identity, revision, artifact).artifactDigest,
  );
});
