import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import {
  describeStaticOutput,
  type StaticFile,
  type StaticOutputManifest,
  staticOutputManifestPath,
} from "../src/features/public-site/static-output.js";

/** Every file of a built web output as a root-relative URL path with its size and digest. */
export async function readStaticFiles(root: string): Promise<StaticFile[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files: StaticFile[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const absolute = join(entry.parentPath, entry.name);
    const path = `/${relative(root, absolute).split(sep).join("/")}`;
    if (path === staticOutputManifestPath) continue;
    const body = await readFile(absolute);
    files.push({
      path,
      bytes: body.byteLength,
      sha256: createHash("sha256").update(body).digest("hex"),
    });
  }
  return files;
}

/** Writes `/static-output.json`, the file list and expected responses for the release wiring. */
export async function writeStaticOutputManifest(
  root: string,
  generator: string,
): Promise<StaticOutputManifest> {
  const manifest = describeStaticOutput(generator, await readStaticFiles(root));
  await writeFile(
    join(root, staticOutputManifestPath.slice(1)),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return manifest;
}
