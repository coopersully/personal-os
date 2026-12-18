import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pgTable, text, uuid } from "drizzle-orm/pg-core";

const repository = fileURLToPath(new URL("../../../", import.meta.url));
const archiveCommit = "f567b7b378a5c3d3d2080fd06ab3b379e5ac54d8";
const archivePath = "packages/database/migrations";
const extracted = new Map<string, string>();

/**
 * The active migrations after the baseline. A database brought up through the archive must apply
 * these too before it matches the current schema.
 */
export function currentMigrations(): string {
  return fileURLToPath(new URL("../migrations", import.meta.url));
}

export function historicalMigrations(...segments: string[]): string {
  return extract(archiveCommit, ...segments);
}

export function activeCardPreviewMigrations(): string {
  return extract("b8a060eb530081b320ece1d8a70778a13b7dec86");
}

function extract(commit: string, ...segments: string[]): string {
  const existing = extracted.get(commit);
  if (existing) return join(existing, archivePath, ...segments);
  const directory = mkdtempSync(join(tmpdir(), "personal-os-archived-migrations-"));
  try {
    const archive = execFileSync("git", ["archive", commit, archivePath], {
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
  extracted.set(commit, directory);
  process.once("exit", () => rmSync(directory, { force: true, recursive: true }));
  return join(directory, archivePath, ...segments);
}

/** Stable subset for inserts against the archived schema before current account columns exist. */
export const historicalUsers = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  planningTimezone: text("planning_timezone").notNull().default("UTC"),
});
