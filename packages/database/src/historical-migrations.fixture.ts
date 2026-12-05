import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../../", import.meta.url));
const archiveCommit = "a5c6f62cbdae65fc61472197095ca71663b42ba6";
const archivePath = "packages/database/migrations";
let extracted: string | undefined;

export function historicalMigrations(...segments: string[]): string {
  if (extracted) return join(extracted, archivePath, ...segments);
  const directory = mkdtempSync(join(tmpdir(), "personal-os-archived-migrations-"));
  try {
    const archive = execFileSync("git", ["archive", archiveCommit, archivePath], {
      cwd: repository,
      maxBuffer: 16 * 1024 * 1024,
    });
    execFileSync("tar", ["-xf", "-", "-C", directory], { input: archive });
  } catch (error) {
    rmSync(directory, { force: true, recursive: true });
    throw new Error("The immutable migration fixture requires the archived Git commit.", {
      cause: error,
    });
  }
  extracted = directory;
  process.once("exit", () => rmSync(directory, { force: true, recursive: true }));
  return join(directory, archivePath, ...segments);
}
