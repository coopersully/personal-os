import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { checkViteEntry, signedArtifact, signedRenderer } from "./signed-renderer.mjs";

const desktop = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(desktop, path), "utf8");
const base = JSON.parse(read("src-tauri/tauri.conf.json"));
const vite = JSON.parse(read("src-tauri/tauri.vite.conf.json"));
const overlay = "src-tauri/tauri.vite.conf.json";

test("both signed Mac selectors stay on Vite independently of the unsigned Expo build", () => {
  const workflow = read("../../.github/workflows/release.yml");
  const script = read("macos/scripts/release.sh");
  const fromWorkflow = workflow.match(/^\s+PERSONAL_OS_TAURI_CONFIG: (\S+)$/m)?.[1];
  const fallback = script.match(/renderer_config="\${PERSONAL_OS_TAURI_CONFIG:-([^}]+)}"/)?.[1];
  assert.equal(fromWorkflow, overlay);
  assert.equal(fallback, overlay);
  assert.match(script, /tauri build .*--config "\$renderer_config"/);
  assert.match(script, /signed-renderer\.mjs" "\$renderer_config" "\$image" "\$archive"/);
  assert.match(read("../../deploy/mac-mini/build.mjs"), /"WEB_OUTPUT=vite"/);
  assert.throws(() => signedRenderer("src-tauri/tauri.conf.json", base, base, "local"), /parity/);
  assert.throws(() => signedRenderer(overlay, base, base, "local"), /parity/);
});

test("a Vite override cannot certify an Expo or empty frontend", () => {
  checkViteEntry('<script type="module" crossorigin src="/assets/index-abc.js"></script>');
  assert.throws(
    () => checkViteEntry('<script src="/_expo/static/js/web/entry-abc.js"></script>'),
    /entry/,
  );
  assert.throws(() => checkViteEntry("<html></html>"), /entry/);
});

test("receipts distinguish a changed config from different final package bytes", (t) => {
  const root = mkdtempSync(join(tmpdir(), "nohmi-renderer-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const artifact = join(root, "test.app.tar.gz");
  const revision = "a".repeat(40);
  const identity = signedRenderer(overlay, base, vite, "https://api.example.test");
  assert.equal(identity.channel, "mac-signed");
  assert.equal(identity.renderer, "vite");
  assert.equal(identity.shell, "web");
  assert.notEqual(identity.configDigest, signedRenderer(overlay, base, vite, "local").configDigest);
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
