// Signed Mac releases package the same Expo renderer as every other build (expo-renderer.mjs).
// This checks the configuration before signing and records what each final artifact contains.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertDesktopExport, rendererDist } from "./expo-renderer.mjs";

const desktop = resolve(import.meta.dirname, "..");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function signedRenderer(config, apiOrigin) {
  if (
    config.build?.frontendDist !== "../../mobile/dist-desktop" ||
    config.build?.beforeBuildCommand !== "node scripts/expo-renderer.mjs build"
  )
    throw new Error("Signed Mac releases require the Expo renderer.");
  return {
    channel: "mac-signed",
    renderer: "expo-export",
    shell: "expo-native",
    configDigest: digest(JSON.stringify({ config, apiOrigin })),
  };
}

export function signedArtifact(identity, revision, artifact) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Full release revision required.");
  return {
    ...identity,
    revision,
    artifact: basename(artifact),
    artifactDigest: digest(readFileSync(artifact)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const artifacts = process.argv.slice(2);
  const identity = signedRenderer(
    JSON.parse(readFileSync(join(desktop, "src-tauri/tauri.conf.json"), "utf8")),
    process.env.VITE_API_BASE_URL,
  );
  if (artifacts.length) {
    // The frontend Tauri actually packaged, as well as the configuration that asked for it.
    assertDesktopExport(rendererDist);
    const revision = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: desktop,
      encoding: "utf8",
    }).trim();
    const output = join(desktop, "src-tauri/target/release/bundle/provenance");
    mkdirSync(output, { recursive: true });
    for (const artifact of artifacts) {
      const receipt = signedArtifact(identity, revision, artifact);
      writeFileSync(
        join(output, `${receipt.artifact}.json`),
        `${JSON.stringify(receipt, null, 2)}\n`,
      );
    }
  }
}
