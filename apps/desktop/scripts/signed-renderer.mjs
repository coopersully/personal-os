// The signed channel stays on Vite until the separate Mac hands-on gate is closed.
// A green Expo desktop smoke test only identifies the unsigned candidate.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = resolve(import.meta.dirname, "..");
const viteOverlay = "src-tauri/tauri.vite.conf.json";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function signedRenderer(overlay, base, override, apiOrigin) {
  if (
    overlay !== viteOverlay ||
    override.build?.frontendDist !== "../../web/dist" ||
    override.build?.beforeBuildCommand !== "pnpm --dir ../.. --filter @personal-os/web build"
  )
    throw new Error("Signed Mac releases require the Vite overlay until Expo parity is approved.");
  return {
    channel: "mac-signed",
    renderer: "vite",
    shell: "web",
    configDigest: digest(JSON.stringify({ base, override, apiOrigin })),
  };
}

// Check the frontend Tauri actually built as well as the requested override. This is a
// packaging check only. The signed hands-on pass is still required before cutover.
export function checkViteEntry(html) {
  if (!/<script\b[^>]*\bsrc=["']\/assets\/[^"']+\.js["']/.test(html) || html.includes("/_expo/"))
    throw new Error("Signed Mac frontend is missing its Vite entry or includes an Expo entry.");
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
  const [overlay, ...artifacts] = process.argv.slice(2);
  const config = (path) => JSON.parse(readFileSync(join(desktop, path), "utf8"));
  const identity = signedRenderer(
    overlay,
    config("src-tauri/tauri.conf.json"),
    config(viteOverlay),
    process.env.VITE_API_BASE_URL,
  );
  if (artifacts.length) {
    checkViteEntry(readFileSync(join(desktop, "../web/dist/index.html"), "utf8"));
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
